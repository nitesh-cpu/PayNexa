import { Worker } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { createRedisConnection } from './queues.js';
import { pollAndPublishOutbox } from './outboxPublisher.js';
import { startWebhookWorker } from './webhookWorker.js';
import { runPaymentRecoveryCycle } from './recoveryWorker.js';
import { runRiskEvaluation } from '../modules/risk/risk.service.js';
import { executeReconciliationRun } from '../modules/reconciliation/reconciliation.service.js';

logger.info('worker.main', 'Starting PayNexa background workers...');

const webhookWorker = startWebhookWorker();

const riskWorker = new Worker(
  'paynexa-risk',
  async (job) => {
    await runRiskEvaluation(job.data);
  },
  { connection: createRedisConnection(), concurrency: 3 }
);

const reconWorker = new Worker(
  'paynexa-reconciliation',
  async (job) => {
    const { merchantId, periodStart, periodEnd } = job.data;
    await executeReconciliationRun({
      merchantId: merchantId || null,
      periodStart: new Date(periodStart),
      periodEnd: new Date(periodEnd),
    });
  },
  { connection: createRedisConnection(), concurrency: 1 }
);

const outboxTimer = setInterval(() => {
  pollAndPublishOutbox().catch((err) => {
    logger.error('worker.outbox', 'Outbox poll error', { error: err?.message });
  });
}, env.outboxPollIntervalMs);

const recoveryTimer = setInterval(() => {
  runPaymentRecoveryCycle().catch((err) => {
    logger.error('worker.recovery', 'Recovery cycle error', { error: err?.message });
  });
}, 5000);

async function shutdown() {
  logger.info('worker.main', 'Shutting down PayNexa workers...');
  clearInterval(outboxTimer);
  clearInterval(recoveryTimer);
  await Promise.allSettled([
    webhookWorker.close(),
    riskWorker.close(),
    reconWorker.close(),
  ]);
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
