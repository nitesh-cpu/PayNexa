
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeSettlementTotals,
  runSettlementForMerchant,
} from '../src/modules/settlements/settlements.service.js';

import { computeRemainingRefundable } from '../src/modules/refunds/refunds.routes.js';

import {
  classifyReconciliationDiscrepancy,
  classifyJournalDiscrepancy,
  classifyRefundDiscrepancy,
} from '../src/modules/reconciliation/reconciliation.service.js';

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
        return {
          rows: [{
            id: 'batch-1',
            status: params[4],
            gross_minor: params[5],
            refunds_minor: params[6],
            fees_minor: params[7],
            adjustments_minor: params[8],
            net_minor: params[9],
            currency: params[10],
            provider_payout_ref: params[11],
          }],
        };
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

// 3. Refund calculation tests

test('computeRemainingRefundable prevents over-refunding with in-flight refunds', () => {
  const remaining = computeRemainingRefundable(10000, 4000, 3000);
  assert.equal(remaining, 3000);
});

// 4. Payment reconciliation tests

const validPaymentProvider = {
  amount_minor: 5000,
  currency: 'INR',
  status: 'succeeded',
};

const validPaymentTxn = {
  amount_minor: 5000,
  currency: 'INR',
  status: 'succeeded',
};

const validJournal = {
  id: 'journal-1',
  entry_count: 2,
  debit_total: '5000',
  credit_total: '5000',
  currency_count: 1,
  ledger_currency: 'INR',
};

test('payment reconciliation detects missing ledger', () => {
  const result = classifyReconciliationDiscrepancy({
    providerRecord: validPaymentProvider,
    paynexaTxn: validPaymentTxn,
    journal: null,
  });

  assert.equal(result.exception_type, 'missing_ledger_entry');
});

test('payment reconciliation detects amount mismatch', () => {
  const result = classifyReconciliationDiscrepancy({
    providerRecord: { ...validPaymentProvider, amount_minor: 4500 },
    paynexaTxn: validPaymentTxn,
    journal: validJournal,
  });

  assert.equal(result.exception_type, 'amount_mismatch');
});

test('payment reconciliation detects currency mismatch', () => {
  const result = classifyReconciliationDiscrepancy({
    providerRecord: { ...validPaymentProvider, currency: 'USD' },
    paynexaTxn: validPaymentTxn,
    journal: validJournal,
  });

  assert.equal(result.exception_type, 'amount_mismatch');
  assert.match(result.detail, /Currency mismatch/);
});

test('payment reconciliation detects pending provider status', () => {
  const result = classifyReconciliationDiscrepancy({
    providerRecord: { ...validPaymentProvider, status: 'pending' },
    paynexaTxn: validPaymentTxn,
    journal: validJournal,
  });

  assert.equal(result.exception_type, 'status_mismatch');
});

test('payment reconciliation detects failed provider status', () => {
  const result = classifyReconciliationDiscrepancy({
    providerRecord: { ...validPaymentProvider, status: 'failed' },
    paynexaTxn: validPaymentTxn,
    journal: validJournal,
  });

  assert.equal(result.exception_type, 'status_mismatch');
});

test('payment reconciliation safely handles both records being absent', () => {
  const result = classifyReconciliationDiscrepancy({
    providerRecord: null,
    paynexaTxn: null,
    journal: null,
  });

  assert.equal(result, null);
});

// 5. Ledger reconciliation tests

test('ledger reconciliation detects unbalanced debit and credit', () => {
  const result = classifyJournalDiscrepancy({
    journal: {
      ...validJournal,
      debit_total: '5000',
      credit_total: '4500',
    },
    expectedAmount: 5000,
    expectedCurrency: 'INR',
  });

  assert.equal(result.exception_type, 'amount_mismatch');
  assert.match(result.detail, /unbalanced/i);
});

test('ledger reconciliation detects incorrect ledger amount', () => {
  const result = classifyJournalDiscrepancy({
    journal: {
      ...validJournal,
      debit_total: '4500',
      credit_total: '4500',
    },
    expectedAmount: 5000,
    expectedCurrency: 'INR',
  });

  assert.equal(result.exception_type, 'amount_mismatch');
  assert.match(result.detail, /amount mismatch/i);
});

test('ledger reconciliation detects currency mismatch', () => {
  const result = classifyJournalDiscrepancy({
    journal: {
      ...validJournal,
      ledger_currency: 'USD',
    },
    expectedAmount: 5000,
    expectedCurrency: 'INR',
  });

  assert.equal(result.exception_type, 'amount_mismatch');
  assert.match(result.detail, /currency mismatch/i);
});

test('ledger reconciliation detects journal without entries', () => {
  const result = classifyJournalDiscrepancy({
    journal: {
      ...validJournal,
      entry_count: 0,
    },
    expectedAmount: 5000,
    expectedCurrency: 'INR',
  });

  assert.equal(result.exception_type, 'missing_ledger_entry');
});

// 6. Refund reconciliation tests

const validRefund = {
  id: 'refund-1',
  status: 'succeeded',
  amount_minor: 2000,
  currency: 'INR',
};

const validRefundProvider = {
  amount_minor: 2000,
  currency: 'INR',
  status: 'succeeded',
};

const validRefundJournal = {
  ...validJournal,
  debit_total: '2000',
  credit_total: '2000',
};

test('successful refund without provider record creates exception', () => {
  const result = classifyRefundDiscrepancy({
    refund: validRefund,
    providerRecord: null,
    journal: validRefundJournal,
  });

  assert.equal(result.exception_type, 'missing_provider_record');
});

test('successful refund without ledger journal creates exception', () => {
  const result = classifyRefundDiscrepancy({
    refund: validRefund,
    providerRecord: validRefundProvider,
    journal: null,
  });

  assert.equal(result.exception_type, 'missing_ledger_entry');
});

test('processing refund with pending provider record does not require journal', () => {
  const result = classifyRefundDiscrepancy({
    refund: { ...validRefund, status: 'processing' },
    providerRecord: { ...validRefundProvider, status: 'pending' },
    journal: null,
  });

  assert.equal(result, null);
});

test('requested refund is excluded from reconciliation', () => {
  const result = classifyRefundDiscrepancy({
    refund: { ...validRefund, status: 'requested' },
    providerRecord: null,
    journal: null,
  });

  assert.equal(result, null);
});
test('requested refund with posted journal creates status exception', () => {
  const result = classifyRefundDiscrepancy({
    refund: { ...validRefund, status: 'requested' },
    providerRecord: null,
    journal: validRefundJournal,
  });

  assert.equal(result.exception_type, 'status_mismatch');
});

test('failed refund with no provider record or journal is valid', () => {
  const result = classifyRefundDiscrepancy({
    refund: { ...validRefund, status: 'failed' },
    providerRecord: null,
    journal: null,
  });

  assert.equal(result, null);
});

test('failed refund with pending provider record creates status exception', () => {
  const result = classifyRefundDiscrepancy({
    refund: { ...validRefund, status: 'failed' },
    providerRecord: { ...validRefundProvider, status: 'pending' },
    journal: null,
  });

  assert.equal(result.exception_type, 'status_mismatch');
});

test('cancelled refund with pending provider record creates status exception', () => {
  const result = classifyRefundDiscrepancy({
    refund: { ...validRefund, status: 'cancelled' },
    providerRecord: { ...validRefundProvider, status: 'pending' },
    journal: null,
  });

  assert.equal(result.exception_type, 'status_mismatch');
});

// 7. Risk tests

test('refund reconciliation detects provider amount mismatch', () => {
  const result = classifyRefundDiscrepancy({
    refund: validRefund,
    providerRecord: { ...validRefundProvider, amount_minor: 1500 },
    journal: validRefundJournal,
  });

  assert.equal(result.exception_type, 'amount_mismatch');
});

// 7. Risk tests

test('evaluateDeterministicRiskRules flags high amount and velocity', () => {
  const alerts = evaluateDeterministicRiskRules({
    amountMinor: 6000000,
    recentAttemptCount: 6,
    recentDeclineCount: 3,
  });

  assert.equal(alerts.length, 3);
});

// 8. Webhook tests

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
