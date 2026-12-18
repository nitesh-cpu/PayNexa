import { pool } from '../../db/pool.js';

export async function recordAudit(clientOrPool, {
  actorId = null,
  actorType = 'user',
  merchantId = null,
  action,
  targetType,
  targetId,
  reason = null,
  metadata = {},
  requestId = null,
}) {
  const db = clientOrPool || pool;
  await db.query(
    `INSERT INTO audit_logs (actor_id, actor_type, merchant_id, action, target_type, target_id, reason, metadata, request_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      actorId,
      actorType,
      merchantId,
      action,
      targetType,
      String(targetId),
      reason,
      JSON.stringify(metadata),
      requestId,
    ]
  );
}
