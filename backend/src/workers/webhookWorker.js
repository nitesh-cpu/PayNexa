import { Worker } from 'bullmq';
import { pool } from '../db/pool.js';
import { env } from '../config/env.js';
import { decryptSecret, signWebhookPayload } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { createRedisConnection, webhookQueue } from './queues.js';

export function computeBackoffDelayMs(attemptCount) {
  const base = Math.min(60000, 1000 * Math.pow(2, attemptCount));
  const jitter = Math.floor(Math.random() * 500);
  return base + jitter;
}

export async function deliverWebhookJob(deliveryId) {
  const { rows } = await pool.query(
    `SELECT wd.*, we.payload, we.event_type, ep.url, ep.secret_encrypted, ep.enabled
     FROM webhook_deliveries wd
     JOIN webhook_events we ON we.id = wd.event_id
     JOIN webhook_endpoints ep ON ep.id = wd.endpoint_id
     WHERE wd.id = $1`,
    [deliveryId]
  );
  if (rows.length === 0) return;
  const delivery = rows[0];
  if (delivery.status === 'delivered' || delivery.status === 'dead_letter') return;
  if (Number(delivery.attempt_count) >= env.webhookMaxAttempts) {
    await pool.query(
      `UPDATE webhook_deliveries
       SET status = 'dead_letter',
           last_error = COALESCE(last_error, 'Maximum delivery attempts exhausted'),
           updated_at = NOW()
       WHERE id = $1`,
      [deliveryId]
    );
    logger.warn('worker.webhook', 'Webhook moved to dead_letter after max attempts', { delivery_id: deliveryId });
    return;
  }
  if (!delivery.enabled) {
  await pool.query(
    `UPDATE webhook_deliveries
     SET status = 'dead_letter',
         next_attempt_at = NULL,
         last_error = CASE
           WHEN last_error IS NULL THEN 'Endpoint disabled; delivery cancelled'
           ELSE last_error || '; endpoint disabled; retry cancelled'
         END,
         updated_at = NOW()
     WHERE id = $1
       AND status IN ('pending', 'retrying')`,
    [deliveryId]
  );

  logger.warn(
    'worker.webhook',
    'Webhook delivery cancelled because endpoint is disabled',
    { delivery_id: deliveryId }
  );
  return;
}

  const rawBody = JSON.stringify(delivery.payload);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const secret = decryptSecret(delivery.secret_encrypted);
  const signature = signWebhookPayload(secret, timestamp, rawBody);

  const attemptNo = Number(delivery.attempt_count) + 1;
  const start = Date.now();
  let statusCode = null;
  let errorMsg = null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), env.webhookTimeoutMs);

    const response = await fetch(delivery.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-PayNexa-Event-Id': delivery.event_id,
        'X-PayNexa-Event-Type': delivery.event_type,
        'X-PayNexa-Timestamp': timestamp,
        'X-PayNexa-Signature': `t=${timestamp},v1=${signature}`,
      },
      body: rawBody,
      signal: controller.signal,
    });
    clearTimeout(timeout);
    statusCode = response.status;

    if (response.ok) {
      await pool.query(
        `UPDATE webhook_deliveries
         SET status = 'delivered', attempt_count = $1, last_response_code = $2,
             last_duration_ms = $3, last_error = NULL, updated_at = NOW()
         WHERE id = $4`,
        [attemptNo, statusCode, Date.now() - start, deliveryId]
      );
      return;
    }
    errorMsg = `HTTP ${statusCode}`;
  } catch (err) {
    errorMsg = err?.name === 'AbortError' ? 'Webhook request timed out' : (err?.message || 'Network error');
  }

  const durationMs = Date.now() - start;
  if (attemptNo >= env.webhookMaxAttempts) {
    await pool.query(
      `UPDATE webhook_deliveries
       SET status = 'dead_letter', attempt_count = $1, last_response_code = $2,
           last_duration_ms = $3, last_error = $4, updated_at = NOW()
       WHERE id = $5`,
      [attemptNo, statusCode, durationMs, errorMsg, deliveryId]
    );
    logger.warn('worker.webhook', 'Webhook moved to dead_letter', { delivery_id: deliveryId, error: errorMsg });
  } else {
    const delayMs = computeBackoffDelayMs(attemptNo);
    const nextAt = new Date(Date.now() + delayMs);
    await pool.query(
      `UPDATE webhook_deliveries
       SET status = 'retrying', attempt_count = $1, next_attempt_at = $2,
           last_response_code = $3, last_duration_ms = $4, last_error = $5, updated_at = NOW()
       WHERE id = $6`,
      [attemptNo, nextAt, statusCode, durationMs, errorMsg, deliveryId]
    );
    await webhookQueue.add(
      'deliver-webhook',
      { deliveryId },
      { delay: delayMs, jobId: `wh_${deliveryId}_att_${attemptNo}`, removeOnComplete: 200 }
    );
  }
}

export function startWebhookWorker() {
  const worker = new Worker(
    'paynexa-webhooks',
    async (job) => {
      await deliverWebhookJob(job.data.deliveryId);
    },
    { connection: createRedisConnection(), concurrency: 5 }
  );

  worker.on('failed', (job, err) => {
    logger.error('worker.webhook', 'BullMQ webhook job error', {
      job_id: job?.id,
      error: err?.message,
    });
  });

  return worker;
}
