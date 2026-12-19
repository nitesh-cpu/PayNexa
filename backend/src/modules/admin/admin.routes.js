import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { requireSession, requirePlatformRole } from '../../middleware/auth.js';
import { recordAudit } from '../audit/audit.service.js';
import { redisConnection } from '../../workers/queues.js';

const router = express.Router();

router.get(
  '/admin/health',
  requireSession,
  requirePlatformRole(['admin', 'ops', 'platform_developer']),
  async (_req, res, next) => {
    try {
      const [dbCheck, outboxStats, dlqStats, reconStats, simConfig] = await Promise.all([
        pool.query('SELECT NOW() AS db_time'),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_outbox FROM outbox_events`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'dead_letter')::int AS dead_letter_webhooks FROM webhook_deliveries`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS open_exceptions FROM reconciliation_exceptions`),
        pool.query(`SELECT default_scenario, latency_ms, updated_at FROM simulator_configs WHERE merchant_id IS NULL LIMIT 1`),
      ]);

      let redisStatus = 'unknown';
      try {
        if (redisConnection.status === 'ready') {
          await redisConnection.ping();
          redisStatus = 'ok';
        } else {
          redisStatus = redisConnection.status || 'disconnected';
        }
      } catch {
        redisStatus = 'error';
      }

      res.json({
        status: 'ok',
        simulated_mode: true,
        db_time: dbCheck.rows[0].db_time,
        redis_status: redisStatus,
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
  '/admin/overview',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const [merchantsRes, txnsRes, attemptsRes, settlementsRes, reconRes, riskRes, webhooksRes, outboxRes, recentAuditRes] = await Promise.all([
        pool.query(`SELECT COUNT(*)::int AS total_merchants, COUNT(*) FILTER (WHERE status = 'active')::int AS active_merchants FROM merchants`),
        pool.query(`SELECT COUNT(*)::int AS total_txns, COALESCE(SUM(amount_minor), 0)::bigint AS total_volume_minor FROM payment_transactions`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'succeeded')::int AS succeeded_attempts, COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_attempts, COUNT(*) FILTER (WHERE status IN ('pending', 'unknown'))::int AS pending_attempts FROM payment_attempts`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status IN ('created', 'under_review', 'processing'))::int AS pending_settlements, COALESCE(SUM(net_minor) FILTER (WHERE status IN ('created', 'under_review', 'processing')), 0)::bigint AS pending_settlement_minor FROM settlement_batches`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS open_recon_exceptions FROM reconciliation_exceptions`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS active_risk_alerts FROM risk_alerts`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status IN ('dead_letter', 'retrying'))::int AS failed_webhook_deliveries FROM webhook_deliveries`),
        pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_outbox FROM outbox_events`),
        pool.query(`SELECT al.id, al.action, al.target_type, al.target_id, al.created_at, u.email AS actor_email FROM audit_logs al LEFT JOIN users u ON u.id = al.actor_id ORDER BY al.created_at DESC LIMIT 10`),
      ]);

      res.json({
        simulated_mode: true,
        metrics: {
          ...merchantsRes.rows[0],
          ...txnsRes.rows[0],
          ...attemptsRes.rows[0],
          ...settlementsRes.rows[0],
          ...reconRes.rows[0],
          ...riskRes.rows[0],
          ...webhooksRes.rows[0],
          ...outboxRes.rows[0],
        },
        recent_activity: recentAuditRes.rows,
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
        `SELECT m.*, u.email AS owner_email,
                COALESCE(tx.txn_count, 0)::int AS txn_count,
                COALESCE(tx.txn_volume_minor, 0)::bigint AS txn_volume_minor
         FROM merchants m
         JOIN users u ON u.id = m.owner_user_id
         LEFT JOIN (
           SELECT merchant_id, COUNT(*) AS txn_count, SUM(amount_minor) AS txn_volume_minor
           FROM payment_transactions
           GROUP BY merchant_id
         ) tx ON tx.merchant_id = m.id
         ORDER BY m.created_at DESC
         LIMIT 100`
      );
      res.json({ merchants: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/merchants/:id/details',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (req, res, next) => {
    try {
      const merchantId = z.string().uuid().parse(req.params.id);
      const { rows: mRows } = await pool.query(
        `SELECT m.*, u.email AS owner_email, u.name AS owner_name
         FROM merchants m
         JOIN users u ON u.id = m.owner_user_id
         WHERE m.id = $1`,
        [merchantId]
      );
      if (mRows.length === 0) throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found.');

      const [summaryRes, txnsRes, refundsRes, settlementsRes, keysRes, webhooksRes, membersRes, riskRes] = await Promise.all([
        pool.query(
          `SELECT COUNT(*)::int AS txn_count, COALESCE(SUM(amount_minor), 0)::bigint AS volume_minor,
                  COALESCE(SUM(refunded_minor), 0)::bigint AS refunded_minor
           FROM payment_transactions WHERE merchant_id = $1`,
          [merchantId]
        ),
        pool.query(
          `SELECT pt.*, o.merchant_order_ref, pa.payment_method, pa.provider_reference
           FROM payment_transactions pt
           JOIN orders o ON o.id = pt.order_id
           JOIN payment_attempts pa ON pa.id = pt.payment_attempt_id
           WHERE pt.merchant_id = $1 ORDER BY pt.created_at DESC LIMIT 50`,
          [merchantId]
        ),
        pool.query(`SELECT * FROM refunds WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50`, [merchantId]),
        pool.query(`SELECT * FROM settlement_batches WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50`, [merchantId]),
        pool.query(
          `SELECT id, name, key_prefix, mode, status, last_used_at, expires_at, created_at, revoked_at
           FROM api_keys WHERE merchant_id = $1 ORDER BY created_at DESC`,
          [merchantId]
        ),
        pool.query(
          `SELECT id, url, secret_preview, enabled, subscribed_events, created_at, updated_at
           FROM webhook_endpoints WHERE merchant_id = $1 ORDER BY created_at DESC`,
          [merchantId]
        ),
        pool.query(
          `SELECT mm.id, mm.role, mm.status, mm.created_at, u.id AS user_id, u.email, u.name
           FROM merchant_members mm
           JOIN users u ON u.id = mm.user_id
           WHERE mm.merchant_id = $1 ORDER BY mm.created_at ASC`,
          [merchantId]
        ),
        pool.query(`SELECT * FROM risk_alerts WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50`, [merchantId]),
      ]);

      await recordAudit(pool, {
        actorId: req.user.user_id,
        merchantId,
        action: 'admin.merchant_details_viewed',
        targetType: 'merchant',
        targetId: merchantId,
        requestId: req.requestId,
      });

      res.json({
        merchant: mRows[0],
        summary: summaryRes.rows[0],
        transactions: txnsRes.rows,
        refunds: refundsRes.rows,
        settlements: settlementsRes.rows,
        api_keys: keysRes.rows,
        webhooks: webhooksRes.rows,
        members: membersRes.rows,
        risk_alerts: riskRes.rows,
        simulated_mode: true,
      });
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

router.get(
  '/admin/transactions',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT pt.*, o.merchant_order_ref, m.business_name, pa.payment_method, pa.provider_reference
         FROM payment_transactions pt
         JOIN orders o ON o.id = pt.order_id
         JOIN merchants m ON m.id = pt.merchant_id
         JOIN payment_attempts pa ON pa.id = pt.payment_attempt_id
         ORDER BY pt.created_at DESC
         LIMIT 100`
      );
      res.json({ transactions: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/refunds',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT r.*, m.business_name, o.merchant_order_ref
         FROM refunds r
         JOIN merchants m ON m.id = r.merchant_id
         JOIN payment_transactions pt ON pt.id = r.payment_transaction_id
         JOIN orders o ON o.id = pt.order_id
         ORDER BY r.created_at DESC
         LIMIT 100`
      );
      res.json({ refunds: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/settlements',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT sb.*, m.business_name
         FROM settlement_batches sb
         JOIN merchants m ON m.id = sb.merchant_id
         ORDER BY sb.created_at DESC
         LIMIT 100`
      );
      res.json({ settlements: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/risk-alerts',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT ra.*, m.business_name
         FROM risk_alerts ra
         JOIN merchants m ON m.id = ra.merchant_id
         ORDER BY ra.created_at DESC
         LIMIT 100`
      );
      res.json({ alerts: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/webhook-deliveries',
  requireSession,
  requirePlatformRole(['admin', 'ops']),
  async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT wd.id, wd.event_id, wd.endpoint_id, wd.merchant_id, wd.status, wd.attempt_count,
                wd.last_response_code, wd.last_duration_ms, wd.last_error, wd.updated_at,
                we.event_type, ep.url AS endpoint_url, ep.enabled AS endpoint_enabled, m.business_name
         FROM webhook_deliveries wd
         JOIN webhook_events we ON we.id = wd.event_id
         JOIN webhook_endpoints ep ON ep.id = wd.endpoint_id
         JOIN merchants m ON m.id = wd.merchant_id
         ORDER BY wd.updated_at DESC
         LIMIT 100`
      );
      res.json({ deliveries: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

// Platform Developer Read-Only Technical Diagnostics
router.get(
  '/dev/diagnostics',
  requireSession,
  requirePlatformRole(['platform_developer', 'admin']),
  async (_req, res, next) => {
    try {
      const dbStart = Date.now();
      await pool.query('SELECT 1');
      const dbLatencyMs = Date.now() - dbStart;

      let redisStatus = 'unknown';
      try {
        if (redisConnection.status === 'ready') {
          await redisConnection.ping();
          redisStatus = 'ok';
        } else {
          redisStatus = redisConnection.status || 'disconnected';
        }
      } catch {
        redisStatus = 'error';
      }

      const [outboxRes, webhookRes, recoveryRes, failedAttemptsRes, failedDeliveriesRes, simRes] = await Promise.all([
        pool.query(`SELECT status, COUNT(*)::int AS count FROM outbox_events GROUP BY status`),
        pool.query(`SELECT status, COUNT(*)::int AS count FROM webhook_deliveries GROUP BY status`),
        pool.query(`SELECT COUNT(*)::int AS pending_recovery FROM payment_attempts WHERE status IN ('pending', 'unknown')`),
        pool.query(
          `SELECT id, attempt_no, provider, payment_method, status, request_id, failure_code, failure_reason, updated_at
           FROM payment_attempts
           WHERE status IN ('failed', 'unknown')
           ORDER BY updated_at DESC
           LIMIT 25`
        ),
        pool.query(
          `SELECT wd.id, we.event_type, wd.status, wd.attempt_count, wd.last_response_code, wd.last_duration_ms, wd.last_error, wd.updated_at
           FROM webhook_deliveries wd
           JOIN webhook_events we ON we.id = wd.event_id
           WHERE wd.status IN ('retrying', 'dead_letter')
           ORDER BY wd.updated_at DESC
           LIMIT 25`
        ),
        pool.query(`SELECT default_scenario, latency_ms, updated_at FROM simulator_configs WHERE merchant_id IS NULL LIMIT 1`),
      ]);

      res.json({
        simulated_mode: true,
        services: {
          api: 'ok',
          database: { status: 'ok', latency_ms: dbLatencyMs },
          redis: { status: redisStatus },
        },
        queues: {
          outbox: outboxRes.rows,
          webhooks: webhookRes.rows,
          pending_recovery: recoveryRes.rows[0].pending_recovery,
        },
        simulator: simRes.rows[0] || { default_scenario: 'auto', latency_ms: 80 },
        recent_payment_errors: failedAttemptsRes.rows,
        recent_webhook_failures: failedDeliveriesRes.rows,
        missing_capabilities: [
          'Live stdout/file application log streaming is not persisted in PostgreSQL; check container/process stdout.',
        ],
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
