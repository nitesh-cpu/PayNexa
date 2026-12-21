import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { deliverWebhookJob } from '../src/workers/webhookWorker.js';
import { redisConnection, webhookQueue, riskQueue, reconQueue } from '../src/workers/queues.js';

test.after(async () => {
  await Promise.allSettled([
    webhookQueue.close(),
    riskQueue.close(),
    reconQueue.close(),
  ]);
  redisConnection.disconnect();
});

const MERCHANT_A = '11111111-1111-4111-8111-111111111111';
const MERCHANT_B = '22222222-2222-4222-8222-222222222222';
const ENDPOINT_ID = '33333333-3333-4333-8333-333333333333';
const DELIVERY_ID = '44444444-4444-4444-8444-444444444444';
const USER_ID = '55555555-5555-4555-8555-555555555555';

function makeAuthMock({ activeMerchantId = MERCHANT_A, role = 'owner', onQuery }) {
  return async (sql, params) => {
    if (sql.includes('FROM user_sessions s')) {
      return {
        rows: [
          {
            session_id: 'sess-1',
            active_merchant_id: activeMerchantId,
            user_id: USER_ID,
            email: 'owner@acme.test',
            name: 'Owner',
            platform_role: 'user',
            status: 'active',
          },
        ],
      };
    }
    if (sql.includes('FROM merchant_members mm')) {
      if (params[0] !== activeMerchantId) {
        return { rows: [] };
      }
      return {
        rows: [
          {
            role,
            member_status: 'active',
            merchant_status: 'active',
            business_name: 'Acme Digital',
          },
        ],
      };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      if (onQuery) onQuery({ type: 'audit', sql, params });
      return { rows: [] };
    }
    if (onQuery) return onQuery({ type: 'query', sql, params });
    return { rows: [] };
  };
}

test('PATCH /api/v1/webhooks/endpoints/:id/status transitions active -> disabled and writes audit log', async (t) => {
  const auditCalls = [];
  t.mock.method(
    pool,
    'query',
    makeAuthMock({
      onQuery: async ({ type, sql, params }) => {
        if (type === 'audit') {
          auditCalls.push(params);
          return { rows: [] };
        }
        if (sql.includes('UPDATE webhook_endpoints')) {
          assert.equal(params[0], false);
          assert.equal(params[1], ENDPOINT_ID);
          assert.equal(params[2], MERCHANT_A);
          return {
            rows: [
              {
                id: ENDPOINT_ID,
                merchant_id: MERCHANT_A,
                url: 'https://example.test/webhook',
                secret_preview: 'whsec_123456...abcd',
                enabled: false,
                subscribed_events: ['*'],
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            ],
          };
        }
        return { rows: [] };
      },
    })
  );

  const app = createApp();
  const res = await request(app)
    .patch(`/api/v1/webhooks/endpoints/${ENDPOINT_ID}/status`)
    .set('Authorization', 'Bearer sess_valid_token')
    .send({ status: 'disabled' });

  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'disabled');
  assert.equal(res.body.endpoint.enabled, false);
  assert.equal(res.body.endpoint.secret_encrypted, undefined);
  assert.equal(auditCalls.length, 1);
  assert.equal(auditCalls[0][3], 'webhook_endpoint.disabled');
});

test('PATCH /api/v1/webhooks/endpoints/:id/status transitions disabled -> enabled and writes audit log', async (t) => {
  const auditCalls = [];
  t.mock.method(
    pool,
    'query',
    makeAuthMock({
      onQuery: async ({ type, sql, params }) => {
        if (type === 'audit') {
          auditCalls.push(params);
          return { rows: [] };
        }
        if (sql.includes('UPDATE webhook_endpoints')) {
          assert.equal(params[0], true);
          return {
            rows: [
              {
                id: ENDPOINT_ID,
                merchant_id: MERCHANT_A,
                url: 'https://example.test/webhook',
                secret_preview: 'whsec_123456...abcd',
                enabled: true,
                subscribed_events: ['*'],
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            ],
          };
        }
        return { rows: [] };
      },
    })
  );

  const app = createApp();
  const res = await request(app)
    .patch(`/api/v1/webhooks/endpoints/${ENDPOINT_ID}/status`)
    .set('Authorization', 'Bearer sess_valid_token')
    .send({ status: 'enabled' });

  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'enabled');
  assert.equal(res.body.endpoint.enabled, true);
  assert.equal(auditCalls.length, 1);
  assert.equal(auditCalls[0][3], 'webhook_endpoint.enabled');
});

test('PATCH /api/v1/webhooks/endpoints/:id/status rejects non-owner roles and cross-merchant access', async (t) => {
  t.mock.method(pool, 'query', makeAuthMock({ role: 'developer' }));
  const app = createApp();

  const roleRes = await request(app)
    .patch(`/api/v1/webhooks/endpoints/${ENDPOINT_ID}/status`)
    .set('Authorization', 'Bearer sess_valid_token')
    .send({ status: 'disabled' });

  assert.equal(roleRes.status, 403);
  assert.equal(roleRes.body.error.code, 'INSUFFICIENT_ROLE');

  t.mock.restoreAll();

  // Owner of Merchant A trying to access Merchant B's endpoint (returns 404 ENDPOINT_NOT_FOUND)
  t.mock.method(
    pool,
    'query',
    makeAuthMock({
      activeMerchantId: MERCHANT_A,
      role: 'owner',
      onQuery: async ({ sql, params }) => {
        if (sql.includes('UPDATE webhook_endpoints')) {
          assert.equal(params[2], MERCHANT_A);
          return { rows: [] };
        }
        return { rows: [] };
      },
    })
  );

  const crossMerchantRes = await request(app)
    .patch(`/api/v1/webhooks/endpoints/${ENDPOINT_ID}/status`)
    .set('Authorization', 'Bearer sess_valid_token')
    .set('X-Merchant-Id', MERCHANT_B)
    .send({ status: 'disabled' });

  assert.equal(crossMerchantRes.status, 403);
  assert.equal(crossMerchantRes.body.error.code, 'MERCHANT_ACCESS_DENIED');

  const unownedEndpointRes = await request(app)
    .patch(`/api/v1/webhooks/endpoints/${ENDPOINT_ID}/status`)
    .set('Authorization', 'Bearer sess_valid_token')
    .send({ status: 'disabled' });

  assert.equal(unownedEndpointRes.status, 404);
  assert.equal(unownedEndpointRes.body.error.code, 'ENDPOINT_NOT_FOUND');
});

test('deliverWebhookJob skips disabled endpoints without HTTP delivery or deleting history', async (t) => {
  const queries = [];
  t.mock.method(pool, 'query', async (sql, params) => {
    queries.push({ sql, params });
    if (sql.includes('FROM webhook_deliveries wd')) {
      return {
        rows: [
          {
            id: DELIVERY_ID,
            event_id: 'evt-1',
            endpoint_id: ENDPOINT_ID,
            status: 'pending',
            attempt_count: 0,
            payload: { event_id: 'evt-1', event_type: 'payment.succeeded' },
            event_type: 'payment.succeeded',
            url: 'https://example.test/webhook',
            secret_encrypted: '00:00:00',
            enabled: false,
          },
        ],
      };
    }
    return { rows: [] };
  });

  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('fetch should not be called for disabled endpoints');
  });

  await deliverWebhookJob(DELIVERY_ID);

   assert.equal(fetchMock.mock.callCount(), 0);
  assert.equal(queries.length, 2);
  assert.match(queries[1].sql, /UPDATE webhook_deliveries/);
  assert.match(queries[1].sql, /dead_letter/);
  assert.equal(queries.some((q) => q.sql.includes('DELETE')), false);
});

test('POST /api/v1/webhooks/deliveries/:id/replay rejects disabled endpoints and GET deliveries preserves history', async (t) => {
  t.mock.method(
    pool,
    'query',
    makeAuthMock({
      onQuery: async ({ sql }) => {
        if (sql.includes('SELECT wd.id, ep.enabled AS endpoint_enabled')) {
          return { rows: [{ id: DELIVERY_ID, endpoint_enabled: false }] };
        }
        if (sql.includes('SELECT wd.*, we.event_type')) {
          return {
            rows: [
              {
                id: DELIVERY_ID,
                event_id: 'evt-1',
                endpoint_id: ENDPOINT_ID,
                event_type: 'payment.succeeded',
                endpoint_url: 'https://example.test/webhook',
                endpoint_enabled: false,
                status: 'dead_letter',
                attempt_count: 5,
                updated_at: new Date().toISOString(),
              },
            ],
          };
        }
        return { rows: [] };
      },
    })
  );

  const app = createApp();

  const replayRes = await request(app)
    .post(`/api/v1/webhooks/deliveries/${DELIVERY_ID}/replay`)
    .set('Authorization', 'Bearer sess_valid_token');

  assert.equal(replayRes.status, 409);
  assert.equal(replayRes.body.error.code, 'ENDPOINT_DISABLED');

  const historyRes = await request(app)
    .get('/api/v1/webhooks/deliveries')
    .set('Authorization', 'Bearer sess_valid_token');

  assert.equal(historyRes.status, 200);
  assert.equal(historyRes.body.deliveries.length, 1);
  assert.equal(historyRes.body.deliveries[0].id, DELIVERY_ID);
  assert.equal(historyRes.body.deliveries[0].endpoint_enabled, false);
});

test('deliverWebhookJob moves exhausted pending delivery (5 attempts) to dead_letter without HTTP call', async (t) => {
  const updates = [];
  t.mock.method(pool, 'query', async (sql, params) => {
    if (sql.includes('FROM webhook_deliveries wd')) {
      return {
        rows: [
          {
            id: DELIVERY_ID,
            event_id: 'evt-1',
            endpoint_id: ENDPOINT_ID,
            status: 'pending',
            attempt_count: 5,
            last_response_code: 404,
            payload: { event_id: 'evt-1', event_type: 'payment.succeeded' },
            event_type: 'payment.succeeded',
            url: 'https://example.test/webhook',
            secret_encrypted: '00:00:00',
            enabled: true,
          },
        ],
      };
    }
    if (sql.includes('UPDATE webhook_deliveries')) {
      updates.push({ sql, params });
      return { rows: [] };
    }
    return { rows: [] };
  });

  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('fetch should not be called after max attempts are exhausted');
  });

  await deliverWebhookJob(DELIVERY_ID);

  assert.equal(fetchMock.mock.callCount(), 0);
  assert.equal(updates.length, 1);
  assert.match(updates[0].sql, /status = 'dead_letter'/);
  assert.deepEqual(updates[0].params, [DELIVERY_ID]);
});

test('POST /api/v1/webhooks/deliveries/:id/replay resets attempt_count and enqueues job when endpoint is enabled', async (t) => {
  const enqueued = [];
  t.mock.method(webhookQueue, 'add', async (name, data, opts) => {
    enqueued.push({ name, data, opts });
    return { id: 'job-replay-1' };
  });

  t.mock.method(
    pool,
    'query',
    makeAuthMock({
      onQuery: async ({ sql, params }) => {
        if (sql.includes('SELECT wd.id, ep.enabled AS endpoint_enabled')) {
          return { rows: [{ id: DELIVERY_ID, endpoint_enabled: true }] };
        }
        if (sql.includes('UPDATE webhook_deliveries')) {
          assert.match(sql, /attempt_count = 0/);
          assert.equal(params[0], DELIVERY_ID);
          assert.equal(params[1], MERCHANT_A);
          return {
            rows: [
              {
                id: DELIVERY_ID,
                status: 'pending',
                attempt_count: 0,
              },
            ],
          };
        }
        return { rows: [] };
      },
    })
  );

  const app = createApp();
  const res = await request(app)
    .post(`/api/v1/webhooks/deliveries/${DELIVERY_ID}/replay`)
    .set('Authorization', 'Bearer sess_valid_token');

  assert.equal(res.status, 200);
  assert.equal(res.body.delivery.status, 'pending');
  assert.equal(res.body.delivery.attempt_count, 0);
  assert.equal(enqueued.length, 1);
  assert.equal(enqueued[0].name, 'deliver-webhook');
  assert.equal(enqueued[0].data.deliveryId, DELIVERY_ID);
});
