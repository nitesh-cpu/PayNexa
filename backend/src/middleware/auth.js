import { pool } from '../db/pool.js';
import { AppError } from '../utils/errors.js';
import { hashApiKey, sha256 } from '../utils/crypto.js';

/**
 * Resolve dashboard session from Authorization: Bearer <token> or paynexa_session cookie.
 */
async function authenticateSession(req) {
  const authHeader = req.headers.authorization;
  let rawToken = null;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const candidate = authHeader.slice(7).trim();
    if (!candidate.startsWith('pnx_test_')) {
      rawToken = candidate;
    }
  }
  if (!rawToken && req.cookies?.paynexa_session) {
    rawToken = req.cookies.paynexa_session;
  }
  if (!rawToken) return null;

  const tokenHash = sha256(rawToken);
  const { rows } = await pool.query(
    `SELECT s.id AS session_id, s.active_merchant_id, u.id AS user_id, u.email, u.name, u.platform_role, u.status
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()`,
    [tokenHash]
  );

  if (rows.length === 0) return null;
  const user = rows[0];
  if (user.status !== 'active') {
    throw new AppError(403, 'USER_SUSPENDED', 'User account is not active.');
  }
  return user;
}

/**
 * Resolve merchant-scoped API key from X-Api-Key or Authorization: Bearer pnx_test_...
 */
async function authenticateApiKey(req) {
  let fullKey = req.headers['x-api-key'];
  if (!fullKey && typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer pnx_test_')) {
    fullKey = req.headers.authorization.slice(7).trim();
  }
  if (!fullKey || typeof fullKey !== 'string') return null;

  const [prefix] = fullKey.split('.');
  if (!prefix) {
    throw new AppError(401, 'INVALID_API_KEY', 'Malformed API key.');
  }

  const secretHash = hashApiKey(fullKey);
  const { rows } = await pool.query(
    `SELECT k.id AS api_key_id, k.merchant_id, k.mode, k.status AS key_status, k.expires_at,
            m.status AS merchant_status, m.business_name, m.default_currency, m.settlement_cycle, m.fee_bps
     FROM api_keys k
     JOIN merchants m ON m.id = k.merchant_id
     WHERE k.key_prefix = $1 AND k.secret_hash = $2`,
    [prefix, secretHash]
  );

  if (rows.length === 0) {
    throw new AppError(401, 'INVALID_API_KEY', 'Invalid API key.');
  }

  const record = rows[0];
  if (record.key_status !== 'active' || (record.expires_at && new Date(record.expires_at) < new Date())) {
    throw new AppError(401, 'API_KEY_REVOKED', 'API key has been revoked or expired.');
  }
  if (record.merchant_status === 'suspended' || record.merchant_status === 'closed') {
    throw new AppError(403, 'MERCHANT_SUSPENDED', 'Merchant account is suspended or closed.');
  }

  // Update last_used_at asynchronously without blocking request
  pool.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [record.api_key_id]).catch(() => {});

  return record;
}

export async function requireSession(req, _res, next) {
  try {
    const user = await authenticateSession(req);
    if (!user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }
    req.user = user;
    req.authType = 'session';
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireApiKey(req, _res, next) {
  try {
    const apiKey = await authenticateApiKey(req);
    if (!apiKey) {
      throw new AppError(401, 'API_KEY_REQUIRED', 'Valid merchant API key is required.');
    }
    req.apiKey = apiKey;
    req.merchantId = apiKey.merchant_id;
    req.authType = 'api_key';
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireSessionOrApiKey(req, _res, next) {
  try {
    const apiKey = await authenticateApiKey(req);
    if (apiKey) {
      req.apiKey = apiKey;
      req.merchantId = apiKey.merchant_id;
      req.authType = 'api_key';
      return next();
    }

    const user = await authenticateSession(req);
    if (!user) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Session or API key authentication required.');
    }
    req.user = user;
    req.authType = 'session';
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Ensures request is scoped to an authorized merchant and checks role permissions.
 */
export function requireMerchantScope(allowedRoles = ['owner', 'developer', 'finance_ops', 'support']) {
  return async (req, _res, next) => {
    try {
      if (req.authType === 'api_key') {
        // API keys have programmatic access; sensitive owner-only settings use session routes
        return next();
      }

      const requestedMerchantId =
        req.headers['x-merchant-id'] || req.user.active_merchant_id;

      if (!requestedMerchantId) {
        throw new AppError(400, 'MERCHANT_CONTEXT_REQUIRED', 'No active merchant selected.');
      }

      // Platform admin/ops can inspect merchants if needed, but standard merchant routes check membership
      const { rows } = await pool.query(
        `SELECT mm.role, mm.status AS member_status, m.status AS merchant_status, m.business_name
         FROM merchant_members mm
         JOIN merchants m ON m.id = mm.merchant_id
         WHERE mm.merchant_id = $1 AND mm.user_id = $2 AND mm.status = 'active'`,
        [requestedMerchantId, req.user.user_id]
      );

      if (rows.length === 0) {
        throw new AppError(403, 'MERCHANT_ACCESS_DENIED', 'You do not have access to this merchant.');
      }

      const membership = rows[0];
      if (!allowedRoles.includes(membership.role)) {
        throw new AppError(403, 'INSUFFICIENT_ROLE', `Requires one of roles: ${allowedRoles.join(', ')}`);
      }

      req.merchantId = requestedMerchantId;
      req.merchantRole = membership.role;
      req.merchantStatus = membership.merchant_status;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePlatformRole(allowedRoles = ['admin', 'ops']) {
  return (req, _res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.platform_role)) {
      return next(new AppError(403, 'ADMIN_ACCESS_REQUIRED', 'Platform admin or operations permission required.'));
    }
    next();
  };
}
