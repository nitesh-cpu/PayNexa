import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBalancedJournalLines } from '../src/modules/ledger/ledger.service.js';

test('validateBalancedJournalLines accepts balanced INR journal', () => {
  const res = validateBalancedJournalLines(
    [
      { accountId: 'acc1', debitMinor: 50000, creditMinor: 0, currency: 'INR' },
      { accountId: 'acc2', debitMinor: 0, creditMinor: 50000, currency: 'INR' },
    ],
    'INR'
  );
  assert.equal(res.totalDebit, 50000);
  assert.equal(res.totalCredit, 50000);
});

test('validateBalancedJournalLines rejects unbalanced journal', () => {
  assert.throws(
    () =>
      validateBalancedJournalLines(
        [
          { accountId: 'acc1', debitMinor: 50000, creditMinor: 0, currency: 'INR' },
          { accountId: 'acc2', debitMinor: 0, creditMinor: 49900, currency: 'INR' },
        ],
        'INR'
      ),
    (err) => err.code === 'LEDGER_IMBALANCE'
  );
});

test('validateBalancedJournalLines rejects currency mismatch', () => {
  assert.throws(
    () =>
      validateBalancedJournalLines(
        [
          { accountId: 'acc1', debitMinor: 1000, creditMinor: 0, currency: 'INR' },
          { accountId: 'acc2', debitMinor: 0, creditMinor: 1000, currency: 'USD' },
        ],
        'INR'
      ),
    (err) => err.code === 'LEDGER_CURRENCY_MISMATCH'
  );
});
