import express from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';
import { runSettlementForMerchant } from './settlements.service.js';

const router = express.Router();

router.get(
  '/settlements',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT * FROM settlement_batches WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [req.merchantId]
      );
      res.json({ settlements: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/settlements/:id',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM settlement_batches WHERE id = $1 AND merchant_id = $2',
        [req.params.id, req.merchantId]
      );
      if (rows.length === 0) throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Settlement batch not found.');

      const { rows: items } = await pool.query(
        'SELECT * FROM settlement_items WHERE settlement_batch_id = $1 ORDER BY created_at ASC',
        [req.params.id]
      );

      res.json({ settlement: rows[0], items, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/settlements/run',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const body = z.object({
        period_start: z.string().datetime().optional(),
        period_end: z.string().datetime().optional(),
        scenario: z.enum(['paid_simulated', 'delayed', 'failed']).default('paid_simulated'),
      }).parse(req.body || {});

      const periodEnd = body.period_end ? new Date(body.period_end) : new Date();
      const periodStart = body.period_start
        ? new Date(body.period_start)
        : new Date(periodEnd.getTime() - 7 * 86400000);

      const result = await runSettlementForMerchant({
        merchantId: req.merchantId,
        periodStart,
        periodEnd,
        scenario: body.scenario,
      });

      res.status(result?.created ? 201 : 200).json({ ...result, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
