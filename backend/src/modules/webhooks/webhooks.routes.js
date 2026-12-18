import express from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { encryptSecret, generateRandomToken } from '../../utils/crypto.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';
import { recordAudit } from '../audit/audit.service.js';

const router = express.Router();

router.get(
  '/webhooks/endpoints',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'developer']),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, merchant_id, url, secret_preview, enabled, subscribed_events, created_at, updated_at
         FROM webhook_endpoints
         WHERE merchant_id = $1
         ORDER BY created_at DESC`,
        [req.merchantId]
      );
      res.json({ endpoints: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/webhooks/endpoints',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'developer']),
  async (req, res, next) => {
    try {
      const body = z.object({
        url: z.string().url().refine((u) => u.startsWith('https://') || u.startsWith('http://localhost'), {
          message: 'Webhook URL must use HTTPS (or http://localhost for local testing).',
        }),
        subscribed_events: z.array(z.string()).min(1).default(['*']),
      }).parse(req.body);

      const signingSecret = generateRandomToken('whsec', 24);
      const encrypted = encryptSecret(signingSecret);
      const preview = `${signingSecret.slice(0, 12)}...${signingSecret.slice(-4)}`;

      const { rows } = await pool.query(
        `INSERT INTO webhook_endpoints (merchant_id, url, secret_encrypted, secret_preview, enabled, subscribed_events)
         VALUES ($1, $2, $3, $4, TRUE, $5)
         RETURNING id, merchant_id, url, secret_preview, enabled, subscribed_events, created_at`,
        [req.merchantId, body.url, encrypted, preview, JSON.stringify(body.subscribed_events)]
      );

      await recordAudit(pool, {
        actorId: req.user?.user_id || null,
        actorType: req.authType === 'api_key' ? 'api_key' : 'user',
        merchantId: req.merchantId,
        action: 'webhook_endpoint.created',
        targetType: 'webhook_endpoint',
        targetId: rows[0].id,
        metadata: { url: body.url },
        requestId: req.requestId,
      });

      res.status(201).json({
        endpoint: rows[0],
        signing_secret: signingSecret,
        warning: 'Store this webhook signing secret now. Verify X-PayNexa-Signature (HMAC-SHA256 of timestamp + "." + rawBody).',
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/webhooks/deliveries',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'developer']),
  async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit || 50), 100);
      const { rows } = await pool.query(
        `SELECT wd.*, we.event_type, we.payload, ep.url AS endpoint_url
         FROM webhook_deliveries wd
         JOIN webhook_events we ON we.id = wd.event_id
         JOIN webhook_endpoints ep ON ep.id = wd.endpoint_id
         WHERE wd.merchant_id = $1
         ORDER BY wd.created_at DESC
         LIMIT $2`,
        [req.merchantId, limit]
      );
      res.json({ deliveries: rows, simulated_mode: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/webhooks/deliveries/:id/replay',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'developer']),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `UPDATE webhook_deliveries
         SET status = 'pending', next_attempt_at = NOW(), last_error = NULL, updated_at = NOW()
         WHERE id = $1 AND merchant_id = $2
         RETURNING *`,
        [req.params.id, req.merchantId]
      );
      if (rows.length === 0) {
        throw new AppError(404, 'DELIVERY_NOT_FOUND', 'Webhook delivery not found.');
      }

      await recordAudit(pool, {
        actorId: req.user?.user_id || null,
        merchantId: req.merchantId,
        action: 'webhook_delivery.replayed',
        targetType: 'webhook_delivery',
        targetId: rows[0].id,
        requestId: req.requestId,
      });

      res.json({ delivery: rows[0], message: 'Scheduled for replay.' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
