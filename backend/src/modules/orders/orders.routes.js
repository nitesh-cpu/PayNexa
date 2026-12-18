import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { generateRandomToken, sha256 } from '../../utils/crypto.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';
import { executeIdempotent } from '../../middleware/idempotency.js';
import { getProviderAdapter } from '../provider/providerAdapter.js';
import { recordProviderPaymentOutcome } from '../payments/paymentEngine.js';
import { env } from '../../config/env.js';

const router = express.Router();

const createOrderSchema = z.object({
  amount_minor: z.number().int().positive(),
  currency: z.string().trim().toUpperCase().default('INR'),
  merchant_order_ref: z.string().trim().min(1).max(100),
  metadata: z.record(z.any()).optional().default({}),
});

router.post(
  '/orders',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'developer']),
  async (req, res, next) => {
    try {
      const body = createOrderSchema.parse(req.body);
      if (body.currency !== 'INR') {
        throw new AppError(400, 'UNSUPPORTED_CURRENCY', 'Only INR is enabled in Release 1.');
      }

      const idempotencyKey = req.headers['idempotency-key'];
      const result = await executeIdempotent({
        merchantId: req.merchantId,
        operationType: 'create_order',
        key: typeof idempotencyKey === 'string' ? idempotencyKey : null,
        payload: body,
        fn: async () => {
          const order = await withTransaction(async (client) => {
            const { rows: mRows } = await client.query('SELECT status FROM merchants WHERE id = $1', [req.merchantId]);
            if (mRows.length === 0 || mRows[0].status !== 'active') {
              throw new AppError(403, 'MERCHANT_NOT_ACTIVE', 'Merchant must be active to create orders.');
            }

            const { rows } = await client.query(
              `INSERT INTO orders (merchant_id, merchant_order_ref, amount_minor, currency, status, idempotency_key, metadata)
               VALUES ($1, $2, $3, $4, 'created', $5, $6)
               RETURNING *`,
              [
                req.merchantId,
                body.merchant_order_ref,
                body.amount_minor,
                body.currency,
                idempotencyKey || null,
                JSON.stringify(body.metadata),
              ]
            );
            return rows[0];
          });

          return {
            status: 201,
            body: { order, simulated_mode: true },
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
  '/orders',
  requireSessionOrApiKey,
  requireMerchantScope(),
  async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit || 25), 100);
      const { rows } = await pool.query(
        `SELECT * FROM orders WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [req.merchantId, limit]
      );
      res.json({ orders: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/orders/:id',
  requireSessionOrApiKey,
  requireMerchantScope(),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM orders WHERE id = $1 AND merchant_id = $2',
        [req.params.id, req.merchantId]
      );
      if (rows.length === 0) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');

      const { rows: attempts } = await pool.query(
        'SELECT * FROM payment_attempts WHERE order_id = $1 ORDER BY attempt_no ASC',
        [req.params.id]
      );
      const { rows: txns } = await pool.query(
        'SELECT * FROM payment_transactions WHERE order_id = $1',
        [req.params.id]
      );

      res.json({
        order: rows[0],
        attempts,
        payment_transaction: txns[0] || null,
        simulated_mode: true,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/checkout-sessions',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'developer']),
  async (req, res, next) => {
    try {
      const body = z.object({
        order_id: z.string().uuid(),
        expires_in_minutes: z.number().int().min(5).max(1440).default(30),
      }).parse(req.body);

      const session = await withTransaction(async (client) => {
        const { rows: orderRows } = await client.query(
          'SELECT * FROM orders WHERE id = $1 AND merchant_id = $2 FOR UPDATE',
          [body.order_id, req.merchantId]
        );
        if (orderRows.length === 0) {
          throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        }
        const order = orderRows[0];
        if (order.status === 'paid') {
          throw new AppError(409, 'ORDER_ALREADY_PAID', 'Cannot open checkout for an already paid order.');
        }

        const rawToken = generateRandomToken('chk', 24);
        const tokenHash = sha256(rawToken);
        const expiresAt = new Date(Date.now() + body.expires_in_minutes * 60000);

        const { rows: sessRows } = await client.query(
          `INSERT INTO checkout_sessions (order_id, merchant_id, token_hash, status, expires_at)
           VALUES ($1, $2, $3, 'open', $4)
           RETURNING id, order_id, merchant_id, status, expires_at, created_at`,
          [order.id, req.merchantId, tokenHash, expiresAt]
        );

        if (order.status === 'created') {
          await client.query(`UPDATE orders SET status = 'checkout_open', updated_at = NOW() WHERE id = $1`, [order.id]);
        }

        return { ...sessRows[0], checkout_token: rawToken };
      });

      res.status(201).json({
        checkout_session: session,
        checkout_url: `${env.frontendUrl}/checkout/${session.checkout_token}`,
        simulated_mode: true,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Public Hosted Checkout Fetch (Token-authenticated)
router.get('/checkout/:token', async (req, res, next) => {
  try {
    const tokenHash = sha256(req.params.token);
    const { rows } = await pool.query(
      `SELECT cs.id AS session_id, cs.status AS session_status, cs.expires_at,
              o.id AS order_id, o.merchant_order_ref, o.amount_minor, o.currency, o.status AS order_status,
              m.id AS merchant_id, m.business_name
       FROM checkout_sessions cs
       JOIN orders o ON o.id = cs.order_id
       JOIN merchants m ON m.id = cs.merchant_id
       WHERE cs.token_hash = $1`,
      [tokenHash]
    );
    if (rows.length === 0) {
      throw new AppError(404, 'CHECKOUT_NOT_FOUND', 'Checkout session not found.');
    }
    const data = rows[0];
    if (data.session_status === 'open' && new Date(data.expires_at) < new Date()) {
      await pool.query(`UPDATE checkout_sessions SET status = 'expired', updated_at = NOW() WHERE id = $1`, [data.session_id]);
      data.session_status = 'expired';
    }

    res.json({
      checkout: data,
      simulated_mode: true,
      notice: 'SIMULATED PAYMENT ENVIRONMENT — No real money is collected or processed.',
    });
  } catch (err) {
    next(err);
  }
});

// Public Hosted Checkout Pay Action (Tx1 -> ProviderAdapter -> Tx2)
router.post('/checkout/:token/pay', async (req, res, next) => {
  try {
    const body = z.object({
      payment_method: z.enum(['upi', 'card', 'netbanking', 'wallet']),
      scenario: z.enum(['auto', 'success', 'decline', 'pending', 'timeout', 'network_error', 'provider_downtime']).default('auto'),
      simulated_payer_ref: z.string().max(100).optional(),
    }).parse(req.body);

    const tokenHash = sha256(req.params.token);

    // Pre-fetch checkout to derive merchant_id for idempotency
    const { rows: preRows } = await pool.query(
      `SELECT cs.id AS session_id, cs.order_id, cs.merchant_id, cs.status AS session_status, cs.expires_at,
              o.amount_minor, o.currency, o.status AS order_status
       FROM checkout_sessions cs
       JOIN orders o ON o.id = cs.order_id
       WHERE cs.token_hash = $1`,
      [tokenHash]
    );
    if (preRows.length === 0) {
      throw new AppError(404, 'CHECKOUT_NOT_FOUND', 'Checkout session not found.');
    }
    const checkout = preRows[0];

    const idempotencyKey = req.headers['idempotency-key'];
    const execResult = await executeIdempotent({
      merchantId: checkout.merchant_id,
      operationType: 'checkout_pay',
      key: typeof idempotencyKey === 'string' ? idempotencyKey : null,
      payload: { token: req.params.token, ...body },
      fn: async () => {
        // Tx1: Validate order & create payment_attempt BEFORE calling provider adapter
        const attempt = await withTransaction(async (client) => {
          const { rows: orderRows } = await client.query(
            'SELECT * FROM orders WHERE id = $1 FOR UPDATE',
            [checkout.order_id]
          );
          const order = orderRows[0];
          if (order.status === 'paid') {
            throw new AppError(409, 'ORDER_ALREADY_PAID', 'This order has already been paid.');
          }
          if (checkout.session_status !== 'open' || new Date(checkout.expires_at) < new Date()) {
            throw new AppError(410, 'CHECKOUT_EXPIRED', 'Checkout session is expired or closed.');
          }

          const { rows: countRows } = await client.query(
            'SELECT COALESCE(MAX(attempt_no), 0) AS max_no FROM payment_attempts WHERE order_id = $1',
            [order.id]
          );
          const nextAttemptNo = Number(countRows[0].max_no) + 1;

          const { rows: attRows } = await client.query(
            `INSERT INTO payment_attempts (order_id, merchant_id, attempt_no, provider, payment_method, status, request_id, provider_metadata)
             VALUES ($1, $2, $3, 'simulator', $4, 'submitted', $5, $6)
             RETURNING *`,
            [
              order.id,
              checkout.merchant_id,
              nextAttemptNo,
              body.payment_method,
              req.requestId,
              JSON.stringify({ simulated_payer_ref: body.simulated_payer_ref || null }),
            ]
          );

          await client.query(`UPDATE orders SET status = 'processing', updated_at = NOW() WHERE id = $1`, [order.id]);
          return attRows[0];
        });

        // External Provider Call (NO DB transaction held open!)
        const adapter = getProviderAdapter('simulator');
        const providerResult = await adapter.createPayment({
          merchantId: checkout.merchant_id,
          orderId: checkout.order_id,
          attemptId: attempt.id,
          amountMinor: Number(checkout.amount_minor),
          currency: checkout.currency,
          paymentMethod: body.payment_method,
          scenario: body.scenario,
        });

        // Tx2: Persist normalized outcome + atomic ledger + outbox
        const finalized = await recordProviderPaymentOutcome({
          attemptId: attempt.id,
          orderId: checkout.order_id,
          merchantId: checkout.merchant_id,
          amountMinor: Number(checkout.amount_minor),
          currency: checkout.currency,
          outcome: providerResult.outcome,
          providerReference: providerResult.providerReference,
          failureCode: providerResult.failureCode,
          failureReason: providerResult.failureReason,
          metadata: providerResult.metadata,
        });

        return {
          status: providerResult.outcome === 'succeeded' ? 200 : providerResult.outcome === 'failed' ? 402 : 202,
          body: {
            attempt: finalized.attempt,
            order_status: finalized.order.status,
            payment_transaction: finalized.transaction,
            simulated_mode: true,
          },
        };
      },
    });

    res.status(execResult.status).json(execResult.body);
  } catch (err) {
    next(err);
  }
});

export default router;
