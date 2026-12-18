import express from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';
import { recordAudit } from '../audit/audit.service.js';

const router = express.Router();

router.get(
  '/risk/alerts',
  requireSessionOrApiKey,
  requireMerchantScope(),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT * FROM risk_alerts WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [req.merchantId]
      );
      res.json({ alerts: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/risk/alerts/:id/review',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const body = z.object({
        status: z.enum(['acknowledged', 'resolved', 'false_positive']),
      }).parse(req.body);

      const { rows } = await pool.query(
        `UPDATE risk_alerts
         SET status = $1, reviewed_by = $2, updated_at = NOW()
         WHERE id = $3 AND merchant_id = $4
         RETURNING *`,
        [body.status, req.user?.user_id || null, req.params.id, req.merchantId]
      );
      if (rows.length === 0) throw new AppError(404, 'ALERT_NOT_FOUND', 'Risk alert not found.');

      await recordAudit(pool, {
        actorId: req.user?.user_id || null,
        merchantId: req.merchantId,
        action: `risk_alert.${body.status}`,
        targetType: 'risk_alert',
        targetId: rows[0].id,
        requestId: req.requestId,
      });

      res.json({ alert: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
