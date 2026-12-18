import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSettlementTotals } from '../src/modules/settlements/settlements.service.js';
import { computeRemainingRefundable } from '../src/modules/refunds/refunds.routes.js';
import { classifyReconciliationDiscrepancy } from '../src/modules/reconciliation/reconciliation.service.js';
import { evaluateDeterministicRiskRules } from '../src/modules/risk/risk.service.js';
import { signWebhookPayload } from '../src/utils/crypto.js';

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

test('computeRemainingRefundable prevents over-refunding with in-flight refunds', () => {
  const remaining = computeRemainingRefundable(10000, 4000, 3000);
  assert.equal(remaining, 3000);
});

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

test('evaluateDeterministicRiskRules flags high amount and velocity', () => {
  const alerts = evaluateDeterministicRiskRules({
    amountMinor: 6000000,
    recentAttemptCount: 6,
    recentDeclineCount: 3,
  });
  assert.equal(alerts.length, 3);
});

test('signWebhookPayload produces deterministic HMAC-SHA256 signature', () => {
  const sig1 = signWebhookPayload('whsec_test', '1700000000', '{"event":"payment.succeeded"}');
  const sig2 = signWebhookPayload('whsec_test', '1700000000', '{"event":"payment.succeeded"}');
  assert.equal(sig1, sig2);
  assert.equal(sig1.length, 64);
});
