import IORedis from 'ioredis';
import { Queue } from 'bullmq';
import { env } from '../config/env.js';

export function createRedisConnection() {
  return new IORedis(env.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

export const redisConnection = createRedisConnection();

export const webhookQueue = new Queue('paynexa-webhooks', { connection: redisConnection });
export const riskQueue = new Queue('paynexa-risk', { connection: redisConnection });
export const reconQueue = new Queue('paynexa-reconciliation', { connection: redisConnection });
