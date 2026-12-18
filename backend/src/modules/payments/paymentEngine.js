import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { postPaymentJournal } from '../ledger/ledger.service.js';
import { insertOutboxEvent } from '../outbox/outbox.service.js';

const ORDER_TRANSITIONS = {
  created: ['checkout_open', 'processing', 'paid', 'failed', 'cancelled', 'expired'],
  checkout_open: ['processing', 'paid', 'failed', 'cancelled', 'expired'],
  processing: ['paid', 'failed', 'checkout_open'],
  paid: [],
  failed: ['checkout_open', 'processing'],
  cancelled: [],
  expired: [],
};

const ATTEMPT_TRANSITIONS = {
  created: ['submitted', 'pending', 'succeeded', 'failed', 'unknown', 'cancelled'],
  submitted: ['pending', 'succeeded', 'failed', 'unknown', 'cancelled'],
  pending: ['succeeded', 'failed', 'unknown', 'cancelled'],
  unknown: ['succeeded', 'failed', 'pending'],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export function assertValidOrderTransition(fromStatus, toStatus) {
  const allowed = ORDER_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    throw new AppError(409, 'INVALID_ORDER_STATE', `Illegal order state transition: ${fromStatus} -> ${toStatus}`);
  }
}

export function assertValidAttemptTransition(fromStatus, toStatus) {
  const allowed = ATTEMPT_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    throw new AppError(409, 'INVALID_ATTEMPT_STATE', `Illegal payment attempt transition: ${fromStatus} -> ${toStatus}`);
  }
}

/**
 * Persists normalized provider outcome in Tx2.
 * On 'succeeded': atomically updates attempt + order + payment_transaction + double-entry ledger + outbox event.
 */
export async function recordProviderPaymentOutcome({
  attemptId,
  orderId,
  merchantId,
  amountMinor,
  currency,
  outcome,
  providerReference,
  failureCode = null,
  failureReason = null,
  metadata = {},
}) {
  return withTransaction(async (client) => {
    const { rows: attemptRows } = await client.query(
      'SELECT * FROM payment_attempts WHERE id = $1 FOR UPDATE',
      [attemptId]
    );
    if (attemptRows.length === 0) {
      throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Payment attempt not found.');
    }
    const attempt = attemptRows[0];

    const { rows: orderRows } = await client.query(
      'SELECT * FROM orders WHERE id = $1 FOR UPDATE',
      [orderId]
    );
    const order = orderRows[0];

    // If already succeeded, return existing transaction idempotently
    if (attempt.status === 'succeeded') {
      const { rows: txRows } = await client.query(
        'SELECT * FROM payment_transactions WHERE payment_attempt_id = $1',
        [attemptId]
      );
      return { attempt, order, transaction: txRows[0] || null, journal: null };
    }

    if (outcome === 'succeeded') {
      assertValidAttemptTransition(attempt.status, 'succeeded');
      if (order.status === 'paid') {
        throw new AppError(409, 'ORDER_ALREADY_PAID', 'Order has already been paid.');
      }
      assertValidOrderTransition(order.status, 'paid');

      const { rows: updatedAttempt } = await client.query(
        `UPDATE payment_attempts
         SET status = 'succeeded',
             provider_reference = COALESCE($1, provider_reference),
             failure_code = NULL,
             failure_reason = NULL,
             provider_metadata = provider_metadata || $2::jsonb,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [providerReference, JSON.stringify(metadata), attemptId]
      );

      const { rows: updatedOrder } = await client.query(
        `UPDATE orders SET status = 'paid', updated_at = NOW() WHERE id = $1 RETURNING *`,
        [orderId]
      );

      await client.query(
        `UPDATE checkout_sessions SET status = 'completed', updated_at = NOW()
         WHERE order_id = $1 AND status = 'open'`,
        [orderId]
      );

      const { rows: txRows } = await client.query(
        `INSERT INTO payment_transactions (order_id, merchant_id, payment_attempt_id, amount_minor, currency, status)
         VALUES ($1, $2, $3, $4, $5, 'succeeded')
         RETURNING *`,
        [orderId, merchantId, attemptId, amountMinor, currency]
      );
      const transaction = txRows[0];

      // Atomic double-entry ledger posting
      const journal = await postPaymentJournal(client, {
        merchantId,
        paymentTransactionId: transaction.id,
        amountMinor,
        currency,
      });

      // Atomic outbox event
      await insertOutboxEvent(client, {
        merchantId,
        aggregateType: 'payment_transaction',
        aggregateId: transaction.id,
        eventType: 'payment.succeeded',
        payload: {
          payment_transaction_id: transaction.id,
          order_id: orderId,
          payment_attempt_id: attemptId,
          amount_minor: amountMinor,
          currency,
          simulated: true,
        },
      });

      return {
        attempt: updatedAttempt[0],
        order: updatedOrder[0],
        transaction,
        journal,
      };
    }

    if (outcome === 'pending' || outcome === 'unknown') {
      assertValidAttemptTransition(attempt.status, outcome);
      const nextRecoveryAt = new Date(Date.now() + 5000);
      const { rows: updatedAttempt } = await client.query(
        `UPDATE payment_attempts
         SET status = $1,
             provider_reference = COALESCE($2, provider_reference),
             failure_code = $3,
             failure_reason = $4,
             next_recovery_at = $5,
             provider_metadata = provider_metadata || $6::jsonb,
             updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [outcome, providerReference, failureCode, failureReason, nextRecoveryAt, JSON.stringify(metadata), attemptId]
      );

      if (order.status !== 'processing') {
        assertValidOrderTransition(order.status, 'processing');
        await client.query(`UPDATE orders SET status = 'processing', updated_at = NOW() WHERE id = $1`, [orderId]);
      }

      await insertOutboxEvent(client, {
        merchantId,
        aggregateType: 'payment_attempt',
        aggregateId: attemptId,
        eventType: outcome === 'pending' ? 'payment.pending' : 'payment.unknown',
        payload: {
          order_id: orderId,
          payment_attempt_id: attemptId,
          status: outcome,
          failure_code: failureCode,
          simulated: true,
        },
      });

      return { attempt: updatedAttempt[0], order, transaction: null, journal: null };
    }

    // outcome === 'failed'
    assertValidAttemptTransition(attempt.status, 'failed');
    const { rows: updatedAttempt } = await client.query(
      `UPDATE payment_attempts
       SET status = 'failed',
           provider_reference = COALESCE($1, provider_reference),
           failure_code = $2,
           failure_reason = $3,
           provider_metadata = provider_metadata || $4::jsonb,
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [providerReference, failureCode, failureReason, JSON.stringify(metadata), attemptId]
    );

    if (order.status === 'processing' || order.status === 'created' || order.status === 'checkout_open') {
      await client.query(`UPDATE orders SET status = 'failed', updated_at = NOW() WHERE id = $1`, [orderId]);
    }

    await insertOutboxEvent(client, {
      merchantId,
      aggregateType: 'payment_attempt',
      aggregateId: attemptId,
      eventType: 'payment.failed',
      payload: {
        order_id: orderId,
        payment_attempt_id: attemptId,
        failure_code: failureCode,
        failure_reason: failureReason,
        simulated: true,
      },
    });

    return { attempt: updatedAttempt[0], order, transaction: null, journal: null };
  });
}
