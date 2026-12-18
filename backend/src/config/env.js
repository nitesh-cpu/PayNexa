import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  apiBaseUrl: process.env.API_BASE_URL || 'http://localhost:4000/api/v1',
  databaseUrl: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/paynexa',
  pgSsl: process.env.PG_SSL === 'true',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-session-secret-change-me',
  hmacPepper: process.env.HMAC_PEPPER || 'dev-only-hmac-pepper-change-me',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  defaultCurrency: process.env.DEFAULT_CURRENCY || 'INR',
  defaultSettlementCycle: process.env.DEFAULT_SETTLEMENT_CYCLE || 'T+1',
  defaultPlatformFeeBps: Number(process.env.DEFAULT_PLATFORM_FEE_BPS || 0),
  mlAdvisoryEnabled: process.env.ML_ADVISORY_ENABLED !== 'false',
  mlServiceTimeoutMs: Number(process.env.ML_SERVICE_TIMEOUT_MS || 800),
  outboxPollIntervalMs: Number(process.env.OUTBOX_POLL_INTERVAL_MS || 2000),
  webhookMaxAttempts: Number(process.env.WEBHOOK_MAX_ATTEMPTS || 5),
  webhookTimeoutMs: Number(process.env.WEBHOOK_TIMEOUT_MS || 5000),
  recoveryMaxAttempts: Number(process.env.RECOVERY_MAX_ATTEMPTS || 4),
};
