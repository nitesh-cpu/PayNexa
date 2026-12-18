import { withTransaction } from '../db/pool.js';
import { AppError } from '../utils/errors.js';
import { hashRequestPayload } from '../utils/crypto.js';

/**
 * Pure idempotency evaluator for unit testing & runtime use.
 */
export function evaluateIdempotencyRecord(existing, incomingHash) {
  if (!existing) return { action: 'proceed' };
  if (existing.request_hash !== incomingHash) {
    return { action: 'reject_mismatch' };
  }
  if (existing.status === 'in_progress') {
    return { action: 'reject_in_progress' };
  }
  return {
    action: 'replay',
    status: existing.response_status,
    body: existing.response_snapshot,
  };
}

/**
 * Executes an operation idempotently inside PostgreSQL.
 * If no Idempotency-Key header is provided, runs fn() directly.
 */
export async function executeIdempotent({ merchantId, operationType, key, payload, fn }) {
  if (!key) {
    return fn();
  }

  const requestHash = hashRequestPayload(payload);

  const precheck = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT id, request_hash, response_status, response_snapshot, status
       FROM idempotency_records
       WHERE merchant_id = $1 AND operation_type = $2 AND key = $3
       FOR UPDATE`,
      [merchantId, operationType, key]
    );

    const decision = evaluateIdempotencyRecord(rows[0], requestHash);
    if (decision.action === 'reject_mismatch') {
      throw new AppError(
        422,
        'IDEMPOTENCY_KEY_REUSED',
        'The idempotency key was already used with a different request payload.'
      );
    }
    if (decision.action === 'reject_in_progress') {
      throw new AppError(
        409,
        'IDEMPOTENCY_IN_PROGRESS',
        'A request with this idempotency key is currently in progress.'
      );
    }
    if (decision.action === 'replay') {
      return { replay: true, status: decision.status, body: decision.body };
    }

    await client.query(
      `INSERT INTO idempotency_records (merchant_id, operation_type, key, request_hash, status)
       VALUES ($1, $2, $3, $4, 'in_progress')`,
      [merchantId, operationType, key, requestHash]
    );

    return { replay: false };
  });

  if (precheck.replay) {
    return { status: precheck.status, body: precheck.body, replayed: true };
  }

  try {
    const result = await fn();
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE idempotency_records
         SET status = 'completed', response_status = $1, response_snapshot = $2
         WHERE merchant_id = $3 AND operation_type = $4 AND key = $5`,
        [result.status, JSON.stringify(result.body), merchantId, operationType, key]
      );
    });
    return { ...result, replayed: false };
  } catch (err) {
    // Clean up in-progress record on failure so caller can safely retry
    await withTransaction(async (client) => {
      await client.query(
        `DELETE FROM idempotency_records
         WHERE merchant_id = $1 AND operation_type = $2 AND key = $3 AND status = 'in_progress'`,
        [merchantId, operationType, key]
      );
    }).catch(() => {});
    throw err;
  }
}
