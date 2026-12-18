import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { requireSession, requirePlatformRole } from '../../middleware/auth.js';
import { executeReconciliationRun } from './reconciliation.service.js';
import { recordAudit } from '../audit/audit.service.js';

const router = express.Router();

router.post(
  '/reconciliation-runs',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (req, res, next) => {
    try {
      const body = z.object({
        merchant_id: z.string().uuid().optional(),
        period_start: z.string().datetime().optional(),
        period_end: z.string().datetime().optional(),
      }).parse(req.body || {});

      const periodEnd = body.period_end ? new Date(body.period_end) : new Date();
      const periodStart = body.period_start
        ? new Date(body.period_start)
        : new Date(periodEnd.getTime() - 30 * 86400000);

      const run = await executeReconciliationRun({
        merchantId: body.merchant_id || null,
        periodStart,
        periodEnd,
      });

      await recordAudit(pool, {
        actorId: req.user.user_id,
        merchantId: body.merchant_id || null,
        action: 'reconciliation.run_executed',
        targetType: 'reconciliation_run',
        targetId: run.id,
        metadata: { matched: run.matched_count, exceptions: run.exception_count },
        requestId: req.requestId,
      });

      res.status(201).json({ run, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/reconciliation-runs',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM reconciliation_runs ORDER BY started_at DESC LIMIT 50'
      );
      res.json({ runs: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/reconciliation-exceptions',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (req, res, next) => {
    try {
      const status = req.query.status;
      const params = [];
      let where = '';
      if (status) {
        params.push(status);
        where = 'WHERE re.status = $1';
      }
      const { rows } = await pool.query(
        `SELECT re.*, m.business_name
         FROM reconciliation_exceptions re
         JOIN merchants m ON m.id = re.merchant_id
         ${where}
         ORDER BY re.created_at DESC
         LIMIT 100`,
        params
      );
      res.json({ exceptions: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reconciliation-exceptions/:id/resolve',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (req, res, next) => {
    try {
      const body = z.object({
        status: z.enum(['investigating', 'resolved', 'dismissed']),
        resolution_note: z.string().trim().min(5).max(500),
      }).parse(req.body);

      const updated = await withTransaction(async (client) => {
        const { rows } = await client.query(
          `UPDATE reconciliation_exceptions
           SET status = $1,
               resolution_note = $2,
               resolved_by = $3,
               resolved_at = CASE WHEN $1 IN ('resolved', 'dismissed') THEN NOW() ELSE NULL END,
               updated_at = NOW()
           WHERE id = $4
           RETURNING *`,
          [body.status, body.resolution_note, req.user.user_id, req.params.id]
        );
        if (rows.length === 0) {
          throw new AppError(404, 'EXCEPTION_NOT_FOUND', 'Reconciliation exception not found.');
        }

        await recordAudit(client, {
          actorId: req.user.user_id,
          merchantId: rows[0].merchant_id,
          action: `reconciliation_exception.${body.status}`,
          targetType: 'reconciliation_exception',
          targetId: rows[0].id,
          reason: body.resolution_note,
          requestId: req.requestId,
        });

        return rows[0];
      });

      res.json({ exception: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
