import { withTransaction } from '../db/pool.js';
import { logger } from '../utils/logger.js';
import { webhookQueue, riskQueue } from './queues.js';

/**
 * Polls unpublished outbox_events using SKIP LOCKED, creates webhook_events/deliveries,
 * and enqueues BullMQ jobs idempotently.
 */
export async function pollAndPublishOutbox() {
  const claimed = await withTransaction(async (client) => {
    const { rows: events } = await client.query(
      `SELECT * FROM outbox_events
       WHERE status = 'pending'
       ORDER BY created_at ASC
       LIMIT 25
       FOR UPDATE SKIP LOCKED`
    );
    if (events.length === 0) return [];

    const deliveryJobs = [];
    const riskJobs = [];

    for (const ev of events) {
      // Create immutable webhook_event
      const envelope = {
        event_id: ev.id,
        event_type: ev.event_type,
        api_version: 'v1',
        created_at: new Date(ev.created_at).toISOString(),
        merchant_id: ev.merchant_id,
        simulated: true,
        data: ev.payload,
      };

      const { rows: whEventRows } = await client.query(
        `INSERT INTO webhook_events (id, merchant_id, event_type, aggregate_type, aggregate_id, payload)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [ev.id, ev.merchant_id, ev.event_type, ev.aggregate_type, ev.aggregate_id, JSON.stringify(envelope)]
      );

      if (whEventRows.length > 0) {
        const { rows: endpoints } = await client.query(
          `SELECT id, subscribed_events FROM webhook_endpoints
           WHERE merchant_id = $1 AND enabled = TRUE`,
          [ev.merchant_id]
        );

        for (const ep of endpoints) {
          const subs = Array.isArray(ep.subscribed_events) ? ep.subscribed_events : ['*'];
          if (subs.includes('*') || subs.includes(ev.event_type)) {
            const { rows: delRows } = await client.query(
              `INSERT INTO webhook_deliveries (event_id, endpoint_id, merchant_id, status)
               VALUES ($1, $2, $3, 'pending')
               ON CONFLICT (event_id, endpoint_id) DO NOTHING
               RETURNING id`,
              [ev.id, ep.id, ev.merchant_id]
            );
            if (delRows.length > 0) {
              deliveryJobs.push({ deliveryId: delRows[0].id });
            }
          }
        }
      }

      if (ev.event_type === 'payment.succeeded' || ev.event_type === 'payment.failed') {
        riskJobs.push({
          merchantId: ev.merchant_id,
          transactionId: ev.payload?.payment_transaction_id || null,
          paymentAttemptId: ev.payload?.payment_attempt_id || null,
          amountMinor: ev.payload?.amount_minor || 0,
        });
      }

      await client.query(
        `UPDATE outbox_events SET status = 'published', published_at = NOW() WHERE id = $1`,
        [ev.id]
      );
    }

    return { deliveryJobs, riskJobs };
  });

  if (!claimed || (!claimed.deliveryJobs?.length && !claimed.riskJobs?.length)) {
    return 0;
  }

  for (const job of claimed.deliveryJobs) {
    await webhookQueue.add('deliver-webhook', job, {
      jobId: `wh_${job.deliveryId}`,
      removeOnComplete: 200,
      removeOnFail: 200,
    });
  }

  for (const rJob of claimed.riskJobs) {
    await riskQueue.add('evaluate-risk', rJob, {
      removeOnComplete: 200,
      removeOnFail: 200,
    });
  }

  logger.info('worker.outbox', 'Published outbox batch', {
    webhooks_enqueued: claimed.deliveryJobs.length,
    risk_jobs_enqueued: claimed.riskJobs.length,
  });

  return claimed.deliveryJobs.length + claimed.riskJobs.length;
}
