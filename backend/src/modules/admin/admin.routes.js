import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { requireSession, requirePlatformRole } from '../../middleware/auth.js';
import { recordAudit } from '../audit/audit.service.js';

const router = express.Router();

router.get(
  '/admin/health',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const [dbCheck, outboxStats, dlqStats, reconStats, simConfig] = await Promise.all([
        pool.query('SELECT NOW() AS db_time'),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_outbox FROM outbox_events`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'dead_letter')::int AS dead_letter_webhooks FROM webhook_deliveries`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS open_exceptions FROM reconciliation_exceptions`),
        pool.query(`SELECT default_scenario, latency_ms, updated_at FROM simulator_configs WHERE merchant_id IS NULL LIMIT 1`),
      ]);

      res.json({
        status: 'ok',
        simulated_mode: true,
        db_time: dbCheck.rows[0].db_time,
        queues: {
          pending_outbox: outboxStats.rows[0].pending_outbox,
          dead_letter_webhooks: dlqStats.rows[0].dead_letter_webhooks,
          open_recon_exceptions: reconStats.rows[0].open_exceptions,
        },
        simulator: simConfig.rows[0] || { default_scenario: 'auto', latency_ms: 80 },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/merchants',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT m.*, u.email AS owner_email
         FROM merchants m
         JOIN users u ON u.id = m.owner_user_id
         ORDER BY m.created_at DESC
         LIMIT 100`
      );
      res.json({ merchants: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/admin/merchants/:id/status',
  requireSession,
  requirePlatformRole(['admin']),
  async (req, res, next) => {
    try {
      const body = z.object({
        status: z.enum(['pending', 'active', 'suspended', 'closed']),
        reason: z.string().trim().min(3).max(255),
      }).parse(req.body);

      const { rows } = await pool.query(
        `UPDATE merchants SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
        [body.status, req.params.id]
      );
      if (rows.length === 0) throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found.');

      await recordAudit(pool, {
        actorId: req.user.user_id,
        merchantId: rows[0].id,
        action: `admin.merchant_status_${body.status}`,
        targetType: 'merchant',
        targetId: rows[0].id,
        reason: body.reason,
        requestId: req.requestId,
      });

      res.json({ merchant: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/admin/simulator',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (req, res, next) => {
    try {
      const body = z.object({
        default_scenario: z.enum(['auto', 'success', 'decline', 'pending', 'timeout', 'network_error', 'provider_downtime']),
        latency_ms: z.number().int().min(0).max(5000),
      }).parse(req.body);

      const { rows } = await pool.query(
        `INSERT INTO simulator_configs (merchant_id, default_scenario, latency_ms, updated_by)
         VALUES (NULL, $1, $2, $3)
         ON CONFLICT (merchant_id) DO UPDATE
         SET default_scenario = EXCLUDED.default_scenario,
             latency_ms = EXCLUDED.latency_ms,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()
         RETURNING *`,
        [body.default_scenario, body.latency_ms, req.user.user_id]
      );

      await recordAudit(pool, {
        actorId: req.user.user_id,
        action: 'admin.simulator_updated',
        targetType: 'simulator_config',
        targetId: rows[0].id,
        metadata: body,
        requestId: req.requestId,
      });

      res.json({ simulator: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

// Controlled QA endpoint to inject a simulated provider mismatch for reconciliation testing
router.post(
  '/admin/simulator/inject-mismatch',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (req, res, next) => {
    try {
      const body = z.object({
        merchant_id: z.string().uuid(),
        amount_minor: z.number().int().positive().default(150000),
      }).parse(req.body);

      const ref = `sim_orphan_${crypto.randomBytes(6).toString('hex')}`;
      const { rows } = await pool.query(
        `INSERT INTO simulator_provider_records (merchant_id, provider_reference, record_type, amount_minor, currency, status)
         VALUES ($1, $2, 'payment', $3, 'INR', 'succeeded')
         RETURNING *`,
        [body.merchant_id, ref, body.amount_minor]
      );

      await recordAudit(pool, {
        actorId: req.user.user_id,
        merchantId: body.merchant_id,
        action: 'admin.injected_recon_mismatch',
        targetType: 'simulator_provider_record',
        targetId: rows[0].id,
        requestId: req.requestId,
      });

      res.status(201).json({ injected_record: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/audit-logs',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT al.*, u.email AS actor_email
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_id
         ORDER BY al.created_at DESC
         LIMIT 100`
      );
      res.json({ audit_logs: rows });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
