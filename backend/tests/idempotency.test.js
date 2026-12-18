import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateIdempotencyRecord } from '../src/middleware/idempotency.js';

test('idempotency evaluator proceeds when no prior record exists', () => {
  const res = evaluateIdempotencyRecord(undefined, 'hash_abc');
  assert.equal(res.action, 'proceed');
});

test('idempotency evaluator replays when key and request_hash match', () => {
  const res = evaluateIdempotencyRecord(
    { request_hash: 'hash_abc', status: 'completed', response_status: 201, response_snapshot: { ok: true } },
    'hash_abc'
  );
  assert.equal(res.action, 'replay');
  assert.equal(res.status, 201);
  assert.deepEqual(res.body, { ok: true });
});

test('idempotency evaluator rejects when same key is reused with different payload hash', () => {
  const res = evaluateIdempotencyRecord(
    { request_hash: 'hash_abc', status: 'completed', response_status: 201, response_snapshot: { ok: true } },
    'hash_xyz'
  );
  assert.equal(res.action, 'reject_mismatch');
});
