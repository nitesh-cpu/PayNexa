import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { generateApiKeyPair, generateRandomToken } from '../../utils/crypto.js';
import { requireSession, requireMerchantScope } from '../../middleware/auth.js';
import { recordAudit } from '../audit/audit.service.js';
import { env } from '../../config/env.js';

const router = express.Router();

router.post('/', requireSession, async (req, res, next) => {
  try {
    const body = z.object({
      business_name: z.string().trim().min(2).max(150),
      contact_email: z.string().trim().email().toLowerCase(),
      country: z.string().trim().length(2).default('IN'),
      settlement_cycle: z.enum(['T+0', 'T+1', 'T+2']).default('T+1'),
    }).parse(req.body);

    const merchant = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO merchants (owner_user_id, business_name, contact_email, country, default_currency, settlement_cycle, fee_bps)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          req.user.user_id,
          body.business_name,
          body.contact_email,
          body.country.toUpperCase(),
          env.defaultCurrency,
          body.settlement_cycle,
          env.defaultPlatformFeeBps,
        ]
      );
      const created = rows[0];
      await client.query(
        `INSERT INTO merchant_members (merchant_id, user_id, role, status)
         VALUES ($1, $2, 'owner', 'active')`,
        [created.id, req.user.user_id]
      );
      await client.query(
        'UPDATE user_sessions SET active_merchant_id = $1 WHERE id = $2',
        [created.id, req.user.session_id]
      );
      await recordAudit(client, {
        actorId: req.user.user_id,
        merchantId: created.id,
        action: 'merchant.created',
        targetType: 'merchant',
        targetId: created.id,
        requestId: req.requestId,
      });
      return created;
    });

    res.status(201).json({ merchant });
  } catch (err) {
    next(err);
  }
});

router.get('/current', requireSession, requireMerchantScope(), async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM merchants WHERE id = $1', [req.merchantId]);
    if (rows.length === 0) throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant not found.');
    res.json({ merchant: rows[0], role: req.merchantRole });
  } catch (err) {
    next(err);
  }
});

router.patch('/current', requireSession, requireMerchantScope(['owner']), async (req, res, next) => {
  try {
    const body = z.object({
      business_name: z.string().trim().min(2).max(150).optional(),
      contact_email: z.string().trim().email().toLowerCase().optional(),
      settlement_cycle: z.enum(['T+0', 'T+1', 'T+2']).optional(),
    }).parse(req.body);

    const { rows } = await pool.query(
      `UPDATE merchants
       SET business_name = COALESCE($1, business_name),
           contact_email = COALESCE($2, contact_email),
           settlement_cycle = COALESCE($3, settlement_cycle),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [body.business_name ?? null, body.contact_email ?? null, body.settlement_cycle ?? null, req.merchantId]
    );

    await recordAudit(pool, {
      actorId: req.user.user_id,
      merchantId: req.merchantId,
      action: 'merchant.profile_updated',
      targetType: 'merchant',
      targetId: req.merchantId,
      metadata: body,
      requestId: req.requestId,
    });

    res.json({ merchant: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Team Members & Invitations
router.get('/team', requireSession, requireMerchantScope(['owner', 'developer', 'finance_ops', 'support']), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT mm.id, mm.role, mm.status, mm.created_at, u.id AS user_id, u.email, u.name
       FROM merchant_members mm
       JOIN users u ON u.id = mm.user_id
       WHERE mm.merchant_id = $1
       ORDER BY mm.created_at ASC`,
      [req.merchantId]
    );
    res.json({ members: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/team/invite', requireSession, requireMerchantScope(['owner']), async (req, res, next) => {
  try {
    const body = z.object({
      email: z.string().trim().email().toLowerCase(),
      name: z.string().trim().min(2).max(100).optional(),
      role: z.enum(['developer', 'finance_ops', 'support', 'owner']),
    }).parse(req.body);

    const member = await withTransaction(async (client) => {
      let { rows: userRows } = await client.query('SELECT id, email, name FROM users WHERE email = $1', [body.email]);
      let tempPassword = null;

      if (userRows.length === 0) {
        tempPassword = generateRandomToken('pwd', 8);
        const passwordHash = await bcrypt.hash(tempPassword, 10);
        const inserted = await client.query(
          `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name`,
          [body.email, body.name || body.email.split('@')[0], passwordHash]
        );
        userRows = inserted.rows;
      }

      const targetUser = userRows[0];
      const { rows: memRows } = await client.query(
        `INSERT INTO merchant_members (merchant_id, user_id, role, status, invited_by)
         VALUES ($1, $2, $3, 'active', $4)
         ON CONFLICT (merchant_id, user_id)
         DO UPDATE SET role = EXCLUDED.role, status = 'active', updated_at = NOW()
         RETURNING *`,
        [req.merchantId, targetUser.id, body.role, req.user.user_id]
      );

      await recordAudit(client, {
        actorId: req.user.user_id,
        merchantId: req.merchantId,
        action: 'merchant.member_invited',
        targetType: 'user',
        targetId: targetUser.id,
        metadata: { email: body.email, role: body.role },
        requestId: req.requestId,
      });

      return { ...memRows[0], email: targetUser.email, name: targetUser.name, ...(tempPassword ? { simulated_temp_password: tempPassword } : {}) };
    });

    res.status(201).json({ member });
  } catch (err) {
    next(err);
  }
});

// API Keys Lifecycle (Secret revealed ONLY at creation)
router.get('/api-keys', requireSession, requireMerchantScope(['owner', 'developer']), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, key_prefix, mode, status, last_used_at, expires_at, created_at, revoked_at
       FROM api_keys
       WHERE merchant_id = $1
       ORDER BY created_at DESC`,
      [req.merchantId]
    );
    res.json({ api_keys: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/api-keys', requireSession, requireMerchantScope(['owner', 'developer']), async (req, res, next) => {
  try {
    const body = z.object({
      name: z.string().trim().min(2).max(100),
      expires_in_days: z.number().int().min(1).max(365).optional(),
    }).parse(req.body);

    const { prefix, fullKey, secretHash } = generateApiKeyPair();
    const expiresAt = body.expires_in_days
      ? new Date(Date.now() + body.expires_in_days * 86400000)
      : null;

    const { rows } = await pool.query(
      `INSERT INTO api_keys (merchant_id, name, key_prefix, secret_hash, mode, created_by, expires_at)
       VALUES ($1, $2, $3, $4, 'test', $5, $6)
       RETURNING id, name, key_prefix, mode, status, expires_at, created_at`,
      [req.merchantId, body.name, prefix, secretHash, req.user.user_id, expiresAt]
    );

    await recordAudit(pool, {
      actorId: req.user.user_id,
      merchantId: req.merchantId,
      action: 'api_key.created',
      targetType: 'api_key',
      targetId: rows[0].id,
      metadata: { key_prefix: prefix, name: body.name },
      requestId: req.requestId,
    });

    res.status(201).json({
      api_key: rows[0],
      secret_key: fullKey,
      warning: 'Store this secret key securely now. It will not be shown again.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/api-keys/:id/revoke', requireSession, requireMerchantScope(['owner', 'developer']), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `UPDATE api_keys
       SET status = 'revoked', revoked_at = NOW()
       WHERE id = $1 AND merchant_id = $2 AND status = 'active'
       RETURNING id, name, key_prefix, status, revoked_at`,
      [req.params.id, req.merchantId]
    );
    if (rows.length === 0) {
      throw new AppError(404, 'API_KEY_NOT_FOUND', 'Active API key not found.');
    }

    await recordAudit(pool, {
      actorId: req.user.user_id,
      merchantId: req.merchantId,
      action: 'api_key.revoked',
      targetType: 'api_key',
      targetId: rows[0].id,
      requestId: req.requestId,
    });

    res.json({ api_key: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
