
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeSettlementTotals,
  runSettlementForMerchant,
} from '../src/modules/settlements/settlements.service.js';

import { computeRemainingRefundable } from '../src/modules/refunds/refunds.routes.js';
import { classifyReconciliationDiscrepancy } from '../src/modules/reconciliation/reconciliation.service.js';
import { evaluateDeterministicRiskRules } from '../src/modules/risk/risk.service.js';
import { signWebhookPayload } from '../src/utils/crypto.js';

function createSettlementMock({ paymentAmount, refundAmount }) {
  const calls = {
    journal: [],
    outbox: [],
    items: [],
  };

  const client = {
    async query(sql, params = []) {
      if (sql.includes('FROM merchants')) {
        return {
          rows: [{
            id: 'merchant-1',
            settlement_cycle: 'T+1',
            fee_bps: 0,
            default_currency: 'INR',
          }],
        };
      }

      if (sql.includes('FROM payment_transactions')) {
        return {
          rows: paymentAmount > 0
            ? [{ id: 'payment-1', amount_minor: paymentAmount }]
            : [],
        };
      }

      if (sql.includes('FROM refunds')) {
        return {
          rows: refundAmount > 0
            ? [{ id: 'refund-1', amount_minor: refundAmount }]
            : [],
        };
      }

      if (sql.includes('INSERT INTO settlement_batches')) {
        const batch = {
          id: 'batch-1',
          status: params[4],
          gross_minor: params[5],
          refunds_minor: params[6],
          fees_minor: params[7],
          adjustments_minor: params[8],
          net_minor: params[9],
          currency: params[10],
          provider_payout_ref: params[11],
        };

        return { rows: [batch] };
      }

      if (sql.includes('INSERT INTO settlement_items')) {
        calls.items.push({
          sourceType: sql.includes("'payment_transaction'")
            ? 'payment_transaction'
            : 'refund',
          amountMinor: params[3],
          isActive: params[4],
        });

        return { rows: [] };
      }

      throw new Error(`Unexpected SQL query: ${sql}`);
    },
  };

  const dependencies = {
    withTransaction: async (callback) => callback(client),

    postSettlementJournal: async (transactionClient, data) => {
      calls.journal.push(data);
    },

    insertOutboxEvent: async (transactionClient, data) => {
      calls.outbox.push(data);
    },
  };

  return { calls, dependencies };
}

async function runMockSettlement({ paymentAmount, refundAmount }) {
  const mock = createSettlementMock({ paymentAmount, refundAmount });

  const result = await runSettlementForMerchant(
    {
      merchantId: 'merchant-1',
      periodStart: '2026-12-20T00:00:00.000Z',
      periodEnd: '2026-12-20T23:59:59.999Z',
    },
    mock.dependencies
  );

  return { result, calls: mock.calls };
}

// 1. Settlement calculation tests

test('computeSettlementTotals calculates 0% fee T+1 net accurately', () => {
  const totals = computeSettlementTotals({
    payments: [{ amount_minor: 100000 }, { amount_minor: 50000 }],
    refunds: [{ amount_minor: 20000 }],
    feeBps: 0,
  });

  assert.equal(totals.grossMinor, 150000);
  assert.equal(totals.refundsMinor, 20000);
  assert.equal(totals.feesMinor, 0);
  assert.equal(totals.netMinor, 130000);
});

test('computeSettlementTotals handles zero net settlement', () => {
  const totals = computeSettlementTotals({
    payments: [{ amount_minor: 10000 }],
    refunds: [{ amount_minor: 10000 }],
  });

  assert.equal(totals.netMinor, 0);
});

test('computeSettlementTotals handles negative net settlement', () => {
  const totals = computeSettlementTotals({
    payments: [{ amount_minor: 5000 }],
    refunds: [{ amount_minor: 8000 }],
  });

  assert.equal(totals.netMinor, -3000);
});

// 2. Settlement lifecycle tests

test('positive net settlement becomes paid_simulated and posts journal', async () => {
  const { result, calls } = await runMockSettlement({
    paymentAmount: 10000,
    refundAmount: 0,
  });

  assert.equal(result.created, true);
  assert.equal(result.batch.status, 'paid_simulated');
  assert.equal(result.batch.net_minor, 10000);
  assert.ok(result.batch.provider_payout_ref);

  assert.equal(calls.journal.length, 1);
  assert.equal(calls.journal[0].netMinor, 10000);

  assert.equal(calls.outbox.length, 1);
  assert.equal(calls.outbox[0].eventType, 'settlement.paid_simulated');
});

test('zero net settlement becomes under_review without journal posting', async () => {
  const { result, calls } = await runMockSettlement({
    paymentAmount: 10000,
    refundAmount: 10000,
  });

  assert.equal(result.created, true);
  assert.equal(result.batch.status, 'under_review');
  assert.equal(result.batch.net_minor, 0);
  assert.equal(result.batch.provider_payout_ref, null);

  assert.equal(calls.journal.length, 0);

  assert.equal(calls.outbox.length, 1);
  assert.equal(calls.outbox[0].eventType, 'settlement.under_review');
});

test('negative net settlement becomes under_review without journal posting', async () => {
  const { result, calls } = await runMockSettlement({
    paymentAmount: 5000,
    refundAmount: 8000,
  });

  assert.equal(result.created, true);
  assert.equal(result.batch.status, 'under_review');
  assert.equal(result.batch.net_minor, -3000);
  assert.equal(result.batch.provider_payout_ref, null);

  assert.equal(calls.journal.length, 0);

  assert.equal(calls.outbox.length, 1);
  assert.equal(calls.outbox[0].eventType, 'settlement.under_review');
});

// 3. Refund tests

test('computeRemainingRefundable prevents over-refunding with in-flight refunds', () => {
  const remaining = computeRemainingRefundable(10000, 4000, 3000);
  assert.equal(remaining, 3000);
});

// 4. Reconciliation tests

test('classifyReconciliationDiscrepancy detects missing ledger and amount mismatches', () => {
  const missingLedger = classifyReconciliationDiscrepancy({
    providerRecord: { amount_minor: 5000, status: 'succeeded' },
    paynexaTxn: { amount_minor: 5000, status: 'succeeded' },
    journal: null,
  });

  assert.equal(missingLedger.exception_type, 'missing_ledger_entry');

  const amountMismatch = classifyReconciliationDiscrepancy({
    providerRecord: { amount_minor: 5000, status: 'succeeded' },
    paynexaTxn: { amount_minor: 4500, status: 'succeeded' },
    journal: { id: 'j1' },
  });

  assert.equal(amountMismatch.exception_type, 'amount_mismatch');
});

// 5. Risk tests

test('evaluateDeterministicRiskRules flags high amount and velocity', () => {
  const alerts = evaluateDeterministicRiskRules({
    amountMinor: 6000000,
    recentAttemptCount: 6,
    recentDeclineCount: 3,
  });

  assert.equal(alerts.length, 3);
});

// 6. Webhook tests

test('signWebhookPayload produces deterministic HMAC-SHA256 signature', () => {
  const sig1 = signWebhookPayload(
    'whsec_test',
    '1700000000',
    '{"event":"payment.succeeded"}'
  );

  const sig2 = signWebhookPayload(
    'whsec_test',
    '1700000000',
    '{"event":"payment.succeeded"}'
  );

  assert.equal(sig1, sig2);
  assert.equal(sig1.length, 64);
});
