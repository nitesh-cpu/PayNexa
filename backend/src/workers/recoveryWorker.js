import { pool } from '../db/pool.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { getProviderAdapter } from '../modules/provider/providerAdapter.js';
import { recordProviderPaymentOutcome } from '../modules/payments/paymentEngine.js';

/**
 * Smart Payment Recovery (SRS 10.1):
 * Monitors pending/unknown attempts, queries provider status FIRST before any retry,
 * and applies bounded exponential backoff with jitter.
 */
export async function runPaymentRecoveryCycle() {
  const { rows: attempts } = await pool.query(
    `SELECT pa.*, o.amount_minor, o.currency
     FROM payment_attempts pa
     JOIN orders o ON o.id = pa.order_id
     WHERE pa.status IN ('pending', 'unknown')
       AND pa.next_recovery_at <= NOW()
     ORDER BY pa.next_recovery_at ASC
     LIMIT 20`
  );

  if (attempts.length === 0) return 0;

  let processed = 0;
  for (const att of attempts) {
    const adapter = getProviderAdapter(att.provider || 'simulator');
    const inquiry = await adapter.getPaymentStatus({ providerReference: att.provider_reference });

    if (inquiry.outcome === 'succeeded') {
      await recordProviderPaymentOutcome({
        attemptId: att.id,
        orderId: att.order_id,
        merchantId: att.merchant_id,
        amountMinor: Number(att.amount_minor),
        currency: att.currency,
        outcome: 'succeeded',
        providerReference: att.provider_reference,
        metadata: { recovered_by: 'smart_payment_recovery', inquiry_attempt: att.recovery_attempts + 1 },
      });
      logger.info('worker.recovery', 'Recovered pending/unknown payment via status inquiry', {
        attempt_id: att.id,
        order_id: att.order_id,
      });
      processed += 1;
      continue;
    }

    const nextCount = Number(att.recovery_attempts) + 1;
    if (nextCount >= env.recoveryMaxAttempts || inquiry.outcome === 'failed') {
      await recordProviderPaymentOutcome({
        attemptId: att.id,
        orderId: att.order_id,
        merchantId: att.merchant_id,
        amountMinor: Number(att.amount_minor),
        currency: att.currency,
        outcome: 'failed',
        providerReference: att.provider_reference,
        failureCode: inquiry.failureCode || 'RECOVERY_EXHAUSTED',
        failureReason: inquiry.failureReason || 'Max recovery status inquiries exhausted.',
        metadata: { recovered_by: 'smart_payment_recovery', inquiry_attempts: nextCount },
      });
      processed += 1;
    } else {
      const delayMs = Math.min(60000, 2000 * Math.pow(2, nextCount)) + Math.floor(Math.random() * 500);
      await pool.query(
        `UPDATE payment_attempts
         SET recovery_attempts = $1, next_recovery_at = $2, updated_at = NOW()
         WHERE id = $3`,
        [nextCount, new Date(Date.now() + delayMs), att.id]
      );
    }
  }

  return processed;
}
