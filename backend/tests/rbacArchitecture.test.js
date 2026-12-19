import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { redisConnection, webhookQueue, riskQueue, reconQueue } from '../src/workers/queues.js';

const MERCHANT_A = '11111111-1111-4111-8111-111111111111';
const MERCHANT_B = '22222222-2222-4222-8222-222222222222';
const USER_ID = '55555555-5555-4555-8555-555555555555';

test.after(async () => {
  await Promise.allSettled([
    webhookQueue.close(),
    riskQueue.close(),
    reconQueue.close(),
  ]);
  redisConnection.disconnect();
});

function mockSessionPool({ platformRole = 'user', memberRole = 'owner', activeMerchantId = MERCHANT_A, onQuery }) {
  return async (sql, params) => {
    if (sql.includes('FROM user_sessions s')) {
      return {
        rows: [
          {
            session_id: 'sess-rbac-1',
            active_merchant_id: activeMerchantId,
            user_id: USER_ID,
            email: `${platformRole}@paynexa.test`,
            name: 'Test User',
            platform_role: platformRole,
            status: 'active',
          },
        ],
      };
    }
    if (sql.includes('FROM merchant_members mm') && sql.includes('mm.user_id = $2')) {
      if (params[0] !== activeMerchantId) return { rows: [] };
      return {
        rows: [
          {
            role: memberRole,
            member_status: 'active',
            merchant_status: 'active',
            business_name: 'Acme Digital',
          },
        ],
      };
    }
    if (onQuery) return onQuery(sql, params);
    return { rows: [] };
  };
}

test('Platform Developer can access /dev/diagnostics and /admin/health, but is blocked from Admin business endpoints', async (t) => {
  t.mock.method(
    pool,
    'query',
    mockSessionPool({
      platformRole: 'platform_developer',
      activeMerchantId: null,
      onQuery: async (sql) => {
        if (sql.includes('SELECT 1')) return { rows: [{ '?column?': 1 }] };
        if (sql.includes('SELECT NOW() AS db_time')) return { rows: [{ db_time: new Date().toISOString() }] };
        if (sql.includes('pending_outbox')) return { rows: [{ pending_outbox: 0 }] };
        if (sql.includes('dead_letter_webhooks')) return { rows: [{ dead_letter_webhooks: 0 }] };
        if (sql.includes('open_exceptions')) return { rows: [{ open_exceptions: 0 }] };
        if (sql.includes('pending_recovery')) return { rows: [{ pending_recovery: 0 }] };
        return { rows: [] };
      },
    })
  );

  const app = createApp();

  const devRes = await request(app)
    .get('/api/v1/dev/diagnostics')
    .set('Authorization', 'Bearer sess_dev_token');
  assert.equal(devRes.status, 200);
  assert.equal(devRes.body.services.api, 'ok');

  const healthRes = await request(app)
    .get('/api/v1/admin/health')
    .set('Authorization', 'Bearer sess_dev_token');
  assert.equal(healthRes.status, 200);

  const blockedMerchants = await request(app)
    .get('/api/v1/admin/merchants')
    .set('Authorization', 'Bearer sess_dev_token');
  assert.equal(blockedMerchants.status, 403);
  assert.equal(blockedMerchants.body.error.code, 'ADMIN_ACCESS_REQUIRED');

  const blockedOverview = await request(app)
    .get('/api/v1/admin/overview')
    .set('Authorization', 'Bearer sess_dev_token');
  assert.equal(blockedOverview.status, 403);

  const blockedRecon = await request(app)
    .post('/api/v1/reconciliation-runs')
    .set('Authorization', 'Bearer sess_dev_token')
    .send({});
  assert.equal(blockedRecon.status, 403);
});

test('Merchant user cannot access Platform Admin or Platform Developer endpoints', async (t) => {
  t.mock.method(pool, 'query', mockSessionPool({ platformRole: 'user', memberRole: 'owner' }));
  const app = createApp();

  const adminRes = await request(app)
    .get('/api/v1/admin/overview')
    .set('Authorization', 'Bearer sess_merchant_token');
  assert.equal(adminRes.status, 403);
  assert.equal(adminRes.body.error.code, 'ADMIN_ACCESS_REQUIRED');

  const devRes = await request(app)
    .get('/api/v1/dev/diagnostics')
    .set('Authorization', 'Bearer sess_merchant_token');
  assert.equal(devRes.status, 403);
  assert.equal(devRes.body.error.code, 'ADMIN_ACCESS_REQUIRED');
});

test('Merchant Support Agent and Developer roles enforce least-privilege and merchant isolation', async (t) => {
  t.mock.method(pool, 'query', mockSessionPool({ platformRole: 'user', memberRole: 'support' }));
  const app = createApp();

  const txnRes = await request(app)
    .get('/api/v1/transactions')
    .set('Authorization', 'Bearer sess_support_token');
  assert.equal(txnRes.status, 200);

  const ledgerRes = await request(app)
    .get('/api/v1/ledger/accounts')
    .set('Authorization', 'Bearer sess_support_token');
  assert.equal(ledgerRes.status, 403);
  assert.equal(ledgerRes.body.error.code, 'INSUFFICIENT_ROLE');

  const keysRes = await request(app)
    .get('/api/v1/merchants/api-keys')
    .set('Authorization', 'Bearer sess_support_token');
  assert.equal(keysRes.status, 403);
  assert.equal(keysRes.body.error.code, 'INSUFFICIENT_ROLE');

  const crossMerchant = await request(app)
    .get('/api/v1/transactions')
    .set('Authorization', 'Bearer sess_support_token')
    .set('X-Merchant-Id', MERCHANT_B);
  assert.equal(crossMerchant.status, 403);
  assert.equal(crossMerchant.body.error.code, 'MERCHANT_ACCESS_DENIED');
});

test('Platform Admin can inspect merchant details with audit logging and no secret exposure', async (t) => {
  const auditCalls = [];
  t.mock.method(
    pool,
    'query',
    mockSessionPool({
      platformRole: 'admin',
      activeMerchantId: null,
      onQuery: async (sql, params) => {
        if (sql.includes('FROM merchants m') && sql.includes('WHERE m.id = $1')) {
          return {
            rows: [
              {
                id: MERCHANT_A,
                business_name: 'Acme Digital Pvt Ltd',
                owner_email: 'owner@acme.test',
                owner_name: 'Acme Owner',
                status: 'active',
                default_currency: 'INR',
                settlement_cycle: 'T+1',
                fee_bps: 0,
              },
            ],
          };
        }
        if (sql.includes('FROM api_keys')) {
          return {
            rows: [{ id: 'key-1', name: 'Test Key', key_prefix: 'pnx_test_1234', mode: 'test', status: 'active' }],
          };
        }
        if (sql.includes('FROM webhook_endpoints')) {
          return {
            rows: [{ id: 'wh-1', url: 'https://example.test/wh', secret_preview: 'whsec_1234...abcd', enabled: true }],
          };
        }
        if (sql.includes('INSERT INTO audit_logs')) {
          auditCalls.push(params);
          return { rows: [] };
        }
        return { rows: [{ txn_count: 0, volume_minor: 0, refunded_minor: 0 }] };
      },
    })
  );

  const app = createApp();
  const res = await request(app)
    .get(`/api/v1/admin/merchants/${MERCHANT_A}/details`)
    .set('Authorization', 'Bearer sess_admin_token');

  assert.equal(res.status, 200);
  assert.equal(res.body.merchant.business_name, 'Acme Digital Pvt Ltd');
  assert.equal(res.body.api_keys[0].secret_hash, undefined);
  assert.equal(res.body.webhooks[0].secret_encrypted, undefined);
  assert.equal(auditCalls.length, 1);
  assert.equal(auditCalls[0][3], 'admin.merchant_details_viewed');
});
