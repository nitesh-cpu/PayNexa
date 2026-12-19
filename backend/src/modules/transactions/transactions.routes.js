import express from 'express';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';

const router = express.Router();

function escapeCsvCell(value) {
  const str = String(value ?? '');
  const sanitized = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${sanitized.replace(/"/g, '""')}"`;
}

router.get(
  '/transactions',
  requireSessionOrApiKey,
  requireMerchantScope(),
  async (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit || 25), 1), 100);
      const { status, search, from, to, cursor } = req.query;

      const params = [req.merchantId];
      let where = 'WHERE pt.merchant_id = $1';

      if (status) {
        params.push(status);
        where += ` AND pt.status = $${params.length}`;
      }
      if (from) {
        params.push(from);
        where += ` AND pt.created_at >= $${params.length}::timestamptz`;
      }
      if (to) {
        params.push(to);
        where += ` AND pt.created_at <= $${params.length}::timestamptz`;
      }
      if (search) {
        params.push(`%${search}%`);
        where += ` AND (o.merchant_order_ref ILIKE $${params.length} OR pt.id::text ILIKE $${params.length} OR o.id::text ILIKE $${params.length} OR pa.provider_reference ILIKE $${params.length})`;
      }
      if (cursor) {
        params.push(cursor);
        where += ` AND pt.created_at < $${params.length}::timestamptz`;
      }

      params.push(limit + 1);
      const { rows } = await pool.query(
        `SELECT pt.*, o.merchant_order_ref, pa.payment_method, pa.provider_reference, pa.attempt_no
         FROM payment_transactions pt
         JOIN orders o ON o.id = pt.order_id
         JOIN payment_attempts pa ON pa.id = pt.payment_attempt_id
         ${where}
         ORDER BY pt.created_at DESC
         LIMIT $${params.length}`,
        params
      );

      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      const nextCursor = hasMore ? items[items.length - 1].created_at : null;

      res.json({
        transactions: items,
        next_cursor: nextCursor,
        simulated_mode: true,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/transactions/export.csv',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT pt.id, pt.order_id, o.merchant_order_ref, pt.amount_minor, pt.refunded_minor,
                pt.currency, pt.status, pa.payment_method, pa.provider_reference, pt.succeeded_at
         FROM payment_transactions pt
         JOIN orders o ON o.id = pt.order_id
         JOIN payment_attempts pa ON pa.id = pt.payment_attempt_id
         WHERE pt.merchant_id = $1
         ORDER BY pt.created_at DESC
         LIMIT 1000`,
        [req.merchantId]
      );

      const header = [
        'environment',
        'transaction_id',
        'order_id',
        'merchant_order_ref',
        'amount_minor',
        'refunded_minor',
        'currency',
        'status',
        'payment_method',
        'provider_reference',
        'succeeded_at_utc',
      ].join(',');

      const lines = rows.map((r) =>
        [
          'SIMULATED_TEST',
          r.id,
          r.order_id,
          r.merchant_order_ref,
          r.amount_minor,
          r.refunded_minor,
          r.currency,
          r.status,
          r.payment_method,
          r.provider_reference,
          new Date(r.succeeded_at).toISOString(),
        ]
          .map(escapeCsvCell)
          .join(',')
      );

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="paynexa-simulated-transactions.csv"');
      res.send([header, ...lines].join('\n'));
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/payments/:id',
  requireSessionOrApiKey,
  requireMerchantScope(),
  async (req, res, next) => {
    try {
      const { rows: txRows } = await pool.query(
        `SELECT pt.*, o.merchant_order_ref, o.amount_minor AS order_amount_minor, o.status AS order_status
         FROM payment_transactions pt
         JOIN orders o ON o.id = pt.order_id
         WHERE pt.id = $1 AND pt.merchant_id = $2`,
        [req.params.id, req.merchantId]
      );
      if (txRows.length === 0) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
      }
      const transaction = txRows[0];

      const [attemptsRes, refundsRes, journalsRes, webhooksRes] = await Promise.all([
        pool.query('SELECT * FROM payment_attempts WHERE order_id = $1 ORDER BY attempt_no ASC', [transaction.order_id]),
        pool.query('SELECT * FROM refunds WHERE payment_transaction_id = $1 ORDER BY created_at DESC', [transaction.id]),
        pool.query(
          `SELECT lj.*, json_agg(json_build_object(
              'id', le.id, 'account_id', le.account_id, 'debit_minor', le.debit_minor, 'credit_minor', le.credit_minor, 'currency', le.currency
            )) AS entries
           FROM ledger_journals lj
           JOIN ledger_entries le ON le.journal_id = lj.id
           WHERE lj.merchant_id = $1 AND ((lj.source_type = 'payment' AND lj.source_id = $2) OR (lj.source_type = 'refund' AND lj.source_id = ANY(SELECT id FROM refunds WHERE payment_transaction_id = $2)))
           GROUP BY lj.id
           ORDER BY lj.posted_at ASC`,
          [req.merchantId, transaction.id]
        ),
        pool.query(
          `SELECT we.id, we.event_type, we.created_at, wd.status, wd.attempt_count, wd.last_response_code
           FROM webhook_events we
           LEFT JOIN webhook_deliveries wd ON wd.event_id = we.id
           WHERE we.merchant_id = $1 AND (we.aggregate_id = $2 OR we.aggregate_id = ANY(SELECT id FROM refunds WHERE payment_transaction_id = $2))
           ORDER BY we.created_at DESC`,
          [req.merchantId, transaction.id]
        ),
      ]);

      res.json({
        transaction,
        attempts: attemptsRes.rows,
        refunds: refundsRes.rows,
        ledger_journals: journalsRes.rows,
        webhook_events: webhooksRes.rows,
        simulated_mode: true,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
