import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';
import { executeIdempotent } from '../../middleware/idempotency.js';
import { getProviderAdapter } from '../provider/providerAdapter.js';
import { postRefundJournal } from '../ledger/ledger.service.js';
import { insertOutboxEvent } from '../outbox/outbox.service.js';
import { recordAudit } from '../audit/audit.service.js';

const router = express.Router();

const createRefundSchema = z.object({
  amount_minor: z.number().int().positive(),
  reason: z.string().trim().min(2).max(255),
  scenario: z.enum(['success', 'failed', 'pending']).default('success'),
});

/**
 * Pure helper for remaining refundable amount validation.
 */
export function computeRemainingRefundable(capturedMinor, alreadyRefundedMinor, inFlightMinor = 0) {
  return Math.max(0, Number(capturedMinor) - Number(alreadyRefundedMinor) - Number(inFlightMinor));
}

router.post(
  '/payments/:id/refunds',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const body = createRefundSchema.parse(req.body);
      const paymentTransactionId = req.params.id;
      const idempotencyKey = req.headers['idempotency-key'];

      const result = await executeIdempotent({
        merchantId: req.merchantId,
        operationType: 'create_refund',
        key: typeof idempotencyKey === 'string' ? idempotencyKey : null,
        payload: { paymentTransactionId, ...body },
        fn: async () => {
          // Tx1: Row-level lock on payment_transaction to prevent concurrent over-refunding
          const prep = await withTransaction(async (client) => {
            const { rows: txRows } = await client.query(
              `SELECT * FROM payment_transactions WHERE id = $1 AND merchant_id = $2 FOR UPDATE`,
              [paymentTransactionId, req.merchantId]
            );
            if (txRows.length === 0) {
              throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
            }
            const txn = txRows[0];

            const { rows: inFlightRows } = await client.query(
              `SELECT COALESCE(SUM(amount_minor), 0) AS in_flight
               FROM refunds
               WHERE payment_transaction_id = $1 AND status IN ('requested', 'processing')`,
              [paymentTransactionId]
            );
            const remaining = computeRemainingRefundable(
              txn.amount_minor,
              txn.refunded_minor,
              inFlightRows[0].in_flight
            );

            if (body.amount_minor > remaining) {
              throw new AppError(
                422,
                'REFUND_EXCEEDS_REMAINING',
                `Requested refund (${body.amount_minor}) exceeds remaining refundable amount (${remaining}).`
              );
            }

            const { rows: refRows } = await client.query(
              `INSERT INTO refunds (payment_transaction_id, merchant_id, amount_minor, currency, status, idempotency_key, reason, actor_id)
               VALUES ($1, $2, $3, $4, 'processing', $5, $6, $7)
               RETURNING *`,
              [
                paymentTransactionId,
                req.merchantId,
                body.amount_minor,
                txn.currency,
                idempotencyKey || null,
                body.reason,
                req.user?.user_id || null,
              ]
            );

            return { txn, refund: refRows[0] };
          });

          // External Provider Refund Call (NO DB transaction held open)
          const adapter = getProviderAdapter('simulator');
          const providerOutcome = await adapter.createRefund({
            merchantId: req.merchantId,
            orderId: prep.txn.order_id,
            amountMinor: body.amount_minor,
            currency: prep.txn.currency,
            scenario: body.scenario,
          });

          // Tx2: Finalize refund + atomic compensating ledger journal + outbox event
          const finalized = await withTransaction(async (client) => {
            const { rows: txRows } = await client.query(
              'SELECT * FROM payment_transactions WHERE id = $1 FOR UPDATE',
              [paymentTransactionId]
            );
            const txn = txRows[0];

            if (providerOutcome.outcome === 'succeeded') {
              const newRefundedMinor = Number(txn.refunded_minor) + Number(body.amount_minor);
              const newTxnStatus = newRefundedMinor >= Number(txn.amount_minor) ? 'refunded' : 'partially_refunded';

              await client.query(
                `UPDATE payment_transactions SET refunded_minor = $1, status = $2, updated_at = NOW() WHERE id = $3`,
                [newRefundedMinor, newTxnStatus, paymentTransactionId]
              );

              const { rows: updatedRef } = await client.query(
                `UPDATE refunds
                 SET status = 'succeeded', provider_refund_ref = $1, updated_at = NOW()
                 WHERE id = $2
                 RETURNING *`,
                [providerOutcome.providerRefundRef, prep.refund.id]
              );

              const journal = await postRefundJournal(client, {
                merchantId: req.merchantId,
                refundId: prep.refund.id,
                amountMinor: body.amount_minor,
                currency: prep.txn.currency,
              });

              await insertOutboxEvent(client, {
                merchantId: req.merchantId,
                aggregateType: 'refund',
                aggregateId: prep.refund.id,
                eventType: 'refund.succeeded',
                payload: {
                  refund_id: prep.refund.id,
                  payment_transaction_id: paymentTransactionId,
                  amount_minor: body.amount_minor,
                  currency: prep.txn.currency,
                  simulated: true,
                },
              });

              await recordAudit(client, {
                actorId: req.user?.user_id || null,
                actorType: req.authType === 'api_key' ? 'api_key' : 'user',
                merchantId: req.merchantId,
                action: 'refund.succeeded',
                targetType: 'refund',
                targetId: prep.refund.id,
                reason: body.reason,
                metadata: { amount_minor: body.amount_minor },
                requestId: req.requestId,
              });

              return { refund: updatedRef[0], journal };
            }

            const finalStatus = providerOutcome.outcome === 'processing' ? 'processing' : 'failed';
            const { rows: updatedRef } = await client.query(
              `UPDATE refunds
               SET status = $1, provider_refund_ref = $2, failure_reason = $3, updated_at = NOW()
               WHERE id = $4
               RETURNING *`,
              [finalStatus, providerOutcome.providerRefundRef, providerOutcome.failureReason, prep.refund.id]
            );

            await insertOutboxEvent(client, {
              merchantId: req.merchantId,
              aggregateType: 'refund',
              aggregateId: prep.refund.id,
              eventType: finalStatus === 'failed' ? 'refund.failed' : 'refund.processing',
              payload: {
                refund_id: prep.refund.id,
                payment_transaction_id: paymentTransactionId,
                amount_minor: body.amount_minor,
                simulated: true,
              },
            });

            return { refund: updatedRef[0], journal: null };
          });

          return {
            status: finalized.refund.status === 'failed' ? 402 : 201,
            body: { refund: finalized.refund, simulated_mode: true },
          };
        },
      });

      res.status(result.status).json(result.body);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/refunds',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops', 'support']),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT r.*, o.merchant_order_ref
         FROM refunds r
         JOIN payment_transactions pt ON pt.id = r.payment_transaction_id
         JOIN orders o ON o.id = pt.order_id
         WHERE r.merchant_id = $1
         ORDER BY r.created_at DESC
         LIMIT 50`,
        [req.merchantId]
      );
      res.json({ refunds: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/refunds/:id',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops', 'support']),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM refunds WHERE id = $1 AND merchant_id = $2',
        [req.params.id, req.merchantId]
      );
      if (rows.length === 0) throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found.');
      res.json({ refund: rows[0], simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
