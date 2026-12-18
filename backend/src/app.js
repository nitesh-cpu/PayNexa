import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { requestContext } from './middleware/requestContext.js';
import { errorHandler } from './utils/errors.js';

import authRoutes from './modules/auth/auth.routes.js';
import merchantRoutes from './modules/merchants/merchants.routes.js';
import orderRoutes from './modules/orders/orders.routes.js';
import transactionRoutes from './modules/transactions/transactions.routes.js';
import refundRoutes from './modules/refunds/refunds.routes.js';
import ledgerRoutes from './modules/ledger/ledger.routes.js';
import settlementRoutes from './modules/settlements/settlements.routes.js';
import webhookRoutes from './modules/webhooks/webhooks.routes.js';
import reconciliationRoutes from './modules/reconciliation/reconciliation.routes.js';
import riskRoutes from './modules/risk/risk.routes.js';
import reportRoutes from './modules/reports/reports.routes.js';
import adminRoutes from './modules/admin/admin.routes.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.frontendUrl,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(requestContext);

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api/v1', apiLimiter);

  app.get('/healthz', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'paynexa-api',
      simulated_mode: true,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/merchants', merchantRoutes);
  app.use('/api/v1', orderRoutes);
  app.use('/api/v1', transactionRoutes);
  app.use('/api/v1', refundRoutes);
  app.use('/api/v1', ledgerRoutes);
  app.use('/api/v1', settlementRoutes);
  app.use('/api/v1', webhookRoutes);
  app.use('/api/v1', reconciliationRoutes);
  app.use('/api/v1', riskRoutes);
  app.use('/api/v1', reportRoutes);
  app.use('/api/v1', adminRoutes);

  app.use((req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: `Route ${req.method} ${req.originalUrl} not found.`,
        request_id: req.requestId,
      },
    });
  });

  app.use(errorHandler);
  return app;
}
