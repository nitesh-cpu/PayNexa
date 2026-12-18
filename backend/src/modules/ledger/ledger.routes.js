import express from 'express';
import { pool } from '../../db/pool.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';

const router = express.Router();

router.get(
  '/ledger/accounts',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT la.*,
                COALESCE(SUM(le.debit_minor), 0)::bigint AS total_debit_minor,
                COALESCE(SUM(le.credit_minor), 0)::bigint AS total_credit_minor
         FROM ledger_accounts la
         LEFT JOIN ledger_entries le ON le.account_id = la.id
         WHERE la.merchant_id = $1
         GROUP BY la.id
         ORDER BY la.account_code ASC`,
        [req.merchantId]
      );

      res.json({ accounts: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/ledger/journals',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit || 25), 100);
      const { rows } = await pool.query(
        `SELECT lj.*,
                json_agg(json_build_object(
                  'entry_id', le.id,
                  'account_id', le.account_id,
                  'account_code', la.account_code,
                  'account_name', la.account_name,
                  'debit_minor', le.debit_minor,
                  'credit_minor', le.credit_minor,
                  'currency', le.currency
                ) ORDER BY le.created_at ASC) AS entries
         FROM ledger_journals lj
         JOIN ledger_entries le ON le.journal_id = lj.id
         JOIN ledger_accounts la ON la.id = le.account_id
         WHERE lj.merchant_id = $1
         GROUP BY lj.id
         ORDER BY lj.posted_at DESC
         LIMIT $2`,
        [req.merchantId, limit]
      );

      res.json({ journals: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
