import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { generateRandomToken, sha256 } from '../../utils/crypto.js';
import { requireSession } from '../../middleware/auth.js';
import { recordAudit } from '../audit/audit.service.js';
import { env } from '../../config/env.js';

const router = express.Router();

const registerSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  name: z.string().trim().min(2).max(100),
  password: z.string().min(8).max(128),
  business_name: z.string().trim().min(2).max(150).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

router.post('/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(body.password, 10);

    const result = await withTransaction(async (client) => {
      const existing = await client.query('SELECT id FROM users WHERE email = $1', [body.email]);
      if (existing.rows.length > 0) {
        throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      }

      const { rows: userRows } = await client.query(
        `INSERT INTO users (email, name, password_hash, platform_role)
         VALUES ($1, $2, $3, 'user')
         RETURNING id, email, name, platform_role, created_at`,
        [body.email, body.name, passwordHash]
      );
      const user = userRows[0];

      let merchant = null;
      if (body.business_name) {
        const { rows: mRows } = await client.query(
          `INSERT INTO merchants (owner_user_id, business_name, contact_email, default_currency, settlement_cycle, fee_bps)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *`,
          [
            user.id,
            body.business_name,
            body.email,
            env.defaultCurrency,
            env.defaultSettlementCycle,
            env.defaultPlatformFeeBps,
          ]
        );
        merchant = mRows[0];

        await client.query(
          `INSERT INTO merchant_members (merchant_id, user_id, role, status)
           VALUES ($1, $2, 'owner', 'active')`,
          [merchant.id, user.id]
        );
      }

      const rawToken = generateRandomToken('sess', 32);
      const tokenHash = sha256(rawToken);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      await client.query(
        `INSERT INTO user_sessions (user_id, token_hash, active_merchant_id, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [user.id, tokenHash, merchant?.id || null, expiresAt]
      );

      await recordAudit(client, {
        actorId: user.id,
        merchantId: merchant?.id || null,
        action: 'user.registered',
        targetType: 'user',
        targetId: user.id,
        requestId: req.requestId,
      });

      return { user, merchant, rawToken, expiresAt };
    });

    res.cookie('paynexa_session', result.rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.cookieSecure,
      expires: result.expiresAt,
    });

    res.status(201).json({
      user: result.user,
      active_merchant: result.merchant,
      session_token: result.rawToken,
      simulated_mode: true,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const { rows } = await pool.query(
      'SELECT id, email, name, password_hash, platform_role, status FROM users WHERE email = $1',
      [body.email]
    );

    if (rows.length === 0) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const user = rows[0];
    if (user.status !== 'active') {
      throw new AppError(403, 'USER_SUSPENDED', 'User account is suspended or closed.');
    }

    const valid = await bcrypt.compare(body.password, user.password_hash);
    if (!valid) {
      await recordAudit(pool, {
        actorId: user.id,
        action: 'auth.login_failed',
        targetType: 'user',
        targetId: user.id,
        requestId: req.requestId,
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const { rows: memberships } = await pool.query(
      `SELECT m.*, mm.role AS member_role
       FROM merchant_members mm
       JOIN merchants m ON m.id = mm.merchant_id
       WHERE mm.user_id = $1 AND mm.status = 'active'
       ORDER BY m.created_at ASC`,
      [user.id]
    );

    const activeMerchantId = memberships[0]?.id || null;
    const rawToken = generateRandomToken('sess', 32);
    const tokenHash = sha256(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await pool.query(
      `INSERT INTO user_sessions (user_id, token_hash, active_merchant_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [user.id, tokenHash, activeMerchantId, expiresAt]
    );

    await recordAudit(pool, {
      actorId: user.id,
      merchantId: activeMerchantId,
      action: 'auth.login_succeeded',
      targetType: 'user',
      targetId: user.id,
      requestId: req.requestId,
    });

    res.cookie('paynexa_session', rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.cookieSecure,
      expires: expiresAt,
    });

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        platform_role: user.platform_role,
      },
      merchants: memberships,
      active_merchant_id: activeMerchantId,
      session_token: rawToken,
      simulated_mode: true,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireSession, async (req, res, next) => {
  try {
    await pool.query(
      'UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1',
      [req.user.session_id]
    );
    await recordAudit(pool, {
      actorId: req.user.user_id,
      action: 'auth.logout',
      targetType: 'session',
      targetId: req.user.session_id,
      requestId: req.requestId,
    });
    res.clearCookie('paynexa_session');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireSession, async (req, res, next) => {
  try {
    const { rows: memberships } = await pool.query(
      `SELECT m.*, mm.role AS member_role
       FROM merchant_members mm
       JOIN merchants m ON m.id = mm.merchant_id
       WHERE mm.user_id = $1 AND mm.status = 'active'
       ORDER BY m.created_at ASC`,
      [req.user.user_id]
    );

    res.json({
      user: {
        id: req.user.user_id,
        email: req.user.email,
        name: req.user.name,
        platform_role: req.user.platform_role,
      },
      merchants: memberships,
      active_merchant_id: req.user.active_merchant_id || memberships[0]?.id || null,
      simulated_mode: true,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/switch-merchant', requireSession, async (req, res, next) => {
  try {
    const { merchant_id: merchantId } = z.object({ merchant_id: z.string().uuid() }).parse(req.body);
    const { rows } = await pool.query(
      `SELECT role FROM merchant_members WHERE merchant_id = $1 AND user_id = $2 AND status = 'active'`,
      [merchantId, req.user.user_id]
    );
    if (rows.length === 0) {
      throw new AppError(403, 'MERCHANT_ACCESS_DENIED', 'Not an active member of this merchant.');
    }
    await pool.query(
      'UPDATE user_sessions SET active_merchant_id = $1 WHERE id = $2',
      [merchantId, req.user.session_id]
    );
    res.json({ active_merchant_id: merchantId, role: rows[0].role });
  } catch (err) {
    next(err);
  }
});

router.post('/password-reset/request', async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().trim().email().toLowerCase() }).parse(req.body);
    const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    let demoResetToken = null;

    if (rows.length > 0) {
      const rawToken = generateRandomToken('rst', 20);
      await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
        [rows[0].id, sha256(rawToken)]
      );
      if (env.nodeEnv !== 'production') {
        demoResetToken = rawToken;
      }
    }

    res.json({
      message: 'If the email exists, a single-use reset token has been generated.',
      ...(demoResetToken ? { simulated_reset_token: demoResetToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/password-reset/confirm', async (req, res, next) => {
  try {
    const { token, new_password: newPassword } = z.object({
      token: z.string().min(10),
      new_password: z.string().min(8).max(128),
    }).parse(req.body);

    const tokenHash = sha256(token);
    await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, user_id FROM password_reset_tokens
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
         FOR UPDATE`,
        [tokenHash]
      );
      if (rows.length === 0) {
        throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset token is invalid or expired.');
      }
      const passwordHash = await bcrypt.hash(newPassword, 10);
      await client.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
        passwordHash,
        rows[0].user_id,
      ]);
      await client.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [rows[0].id]);
      await client.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1', [rows[0].user_id]);
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
