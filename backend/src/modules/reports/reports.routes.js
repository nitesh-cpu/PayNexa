import express from 'express';
import { pool } from '../../db/pool.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';

const router = express.Router();

router.get(
  '/reports/summary',
  requireSessionOrApiKey,
  requireMerchantScope(),
  async (req, res, next) => {
    try {
      const days = Math.min(Math.max(Number(req.query.days || 30), 1), 365);
      const fromDate = new Date(Date.now() - days * 86400000);

      const [txnSummary, attemptSummary, refundSummary, settlementSummary, openAlerts] = await Promise.all([
        pool.query(
          `SELECT COUNT(*)::int AS total_count,
                  COALESCE(SUM(amount_minor), 0)::bigint AS total_volume_minor
           FROM payment_transactions
           WHERE merchant_id = $1 AND succeeded_at >= $2`,
          [req.merchantId, fromDate]
        ),
        pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE status = 'succeeded')::int AS succeeded_attempts,
             COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_attempts,
             COUNT(*) FILTER (WHERE status IN ('pending', 'unknown'))::int AS pending_attempts,
             COUNT(*)::int AS total_attempts
           FROM payment_attempts
           WHERE merchant_id = $1 AND created_at >= $2`,
          [req.merchantId, fromDate]
        ),
        pool.query(
          `SELECT COUNT(*)::int AS refund_count,
                  COALESCE(SUM(amount_minor), 0)::bigint AS total_refunded_minor
           FROM refunds
           WHERE merchant_id = $1 AND status = 'succeeded' AND created_at >= $2`,
          [req.merchantId, fromDate]
        ),
        pool.query(
          `SELECT COUNT(*) FILTER (WHERE status = 'paid_simulated')::int AS paid_batches,
                  COALESCE(SUM(net_minor) FILTER (WHERE status = 'paid_simulated'), 0)::bigint AS total_settled_minor
           FROM settlement_batches
           WHERE merchant_id = $1 AND created_at >= $2`,
          [req.merchantId, fromDate]
        ),
        pool.query(
          `SELECT COUNT(*)::int AS open_risk_alerts FROM risk_alerts WHERE merchant_id = $1 AND status = 'open'`,
          [req.merchantId]
        ),
      ]);

      res.json({
        simulated_mode: true,
        notice: 'SIMULATED / TEST DATA ONLY — No real money processed.',
        period: { days, from: fromDate.toISOString(), to: new Date().toISOString() },
        currency: 'INR',
        summary: {
          ...txnSummary.rows[0],
          ...attemptSummary.rows[0],
          ...refundSummary.rows[0],
          ...settlementSummary.rows[0],
          ...openAlerts.rows[0],
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
