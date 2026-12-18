import { AppError } from '../../utils/errors.js';

const STANDARD_ACCOUNTS = [
  { code: 'CLEARING_ASSET', name: 'Simulated Provider Clearing Receivable', type: 'asset' },
  { code: 'MERCHANT_PAYABLE', name: 'Merchant Payable Balance', type: 'liability' },
  { code: 'SETTLEMENT_CLEARING', name: 'Simulated Settlement Payout Clearing', type: 'asset' },
  { code: 'PLATFORM_FEE_REVENUE', name: 'Platform Fee Revenue', type: 'revenue' },
];

/**
 * Pure validation helper for double-entry ledger balance.
 * Every posted journal MUST have total debits == total credits in the same currency.
 */
export function validateBalancedJournalLines(lines, currency) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new AppError(500, 'LEDGER_INVALID_JOURNAL', 'A ledger journal must have at least two lines.');
  }

  let totalDebit = 0n;
  let totalCredit = 0n;

  for (const line of lines) {
    const debit = BigInt(line.debitMinor || 0);
    const credit = BigInt(line.creditMinor || 0);

    if (debit < 0n || credit < 0n) {
      throw new AppError(500, 'LEDGER_NEGATIVE_AMOUNT', 'Ledger amounts must be non-negative.');
    }
    if ((debit > 0n && credit > 0n) || (debit === 0n && credit === 0n)) {
      throw new AppError(500, 'LEDGER_INVALID_LINE', 'Each ledger entry must have either a positive debit or a positive credit.');
    }
    if (line.currency && line.currency !== currency) {
      throw new AppError(500, 'LEDGER_CURRENCY_MISMATCH', 'All lines in a journal must share the same currency.');
    }

    totalDebit += debit;
    totalCredit += credit;
  }

  if (totalDebit === 0n || totalDebit !== totalCredit) {
    throw new AppError(
      500,
      'LEDGER_IMBALANCE',
      `Unbalanced ledger journal detected: debits=${totalDebit.toString()} credits=${totalCredit.toString()}`
    );
  }

  return { totalDebit: Number(totalDebit), totalCredit: Number(totalCredit) };
}

export async function ensureMerchantAccounts(client, merchantId, currency = 'INR') {
  const accountMap = {};
  for (const acc of STANDARD_ACCOUNTS) {
    const existing = await client.query(
      `SELECT id FROM ledger_accounts
       WHERE merchant_id = $1 AND account_code = $2 AND currency = $3`,
      [merchantId, acc.code, currency]
    );
    if (existing.rows.length > 0) {
      accountMap[acc.code] = existing.rows[0].id;
    } else {
      const inserted = await client.query(
        `INSERT INTO ledger_accounts (merchant_id, account_code, account_name, account_type, currency)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [merchantId, acc.code, acc.name, acc.type, currency]
      );
      accountMap[acc.code] = inserted.rows[0].id;
    }
  }
  return accountMap;
}

export async function postJournal(client, {
  merchantId,
  sourceType,
  sourceId,
  journalType,
  description,
  currency = 'INR',
  lines,
}) {
  validateBalancedJournalLines(lines, currency);

  const { rows: journalRows } = await client.query(
    `INSERT INTO ledger_journals (merchant_id, source_type, source_id, journal_type, description, status)
     VALUES ($1, $2, $3, $4, $5, 'posted')
     RETURNING *`,
    [merchantId, sourceType, sourceId, journalType, description]
  );
  const journal = journalRows[0];

  for (const line of lines) {
    await client.query(
      `INSERT INTO ledger_entries (journal_id, account_id, debit_minor, credit_minor, currency)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        journal.id,
        line.accountId,
        Number(line.debitMinor || 0),
        Number(line.creditMinor || 0),
        currency,
      ]
    );
  }

  return journal;
}

export async function postPaymentJournal(client, { merchantId, paymentTransactionId, amountMinor, currency }) {
  const accounts = await ensureMerchantAccounts(client, merchantId, currency);
  return postJournal(client, {
    merchantId,
    sourceType: 'payment',
    sourceId: paymentTransactionId,
    journalType: 'payment_capture',
    description: `Simulated payment capture for transaction ${paymentTransactionId}`,
    currency,
    lines: [
      { accountId: accounts.CLEARING_ASSET, debitMinor: amountMinor, creditMinor: 0, currency },
      { accountId: accounts.MERCHANT_PAYABLE, debitMinor: 0, creditMinor: amountMinor, currency },
    ],
  });
}

export async function postRefundJournal(client, { merchantId, refundId, amountMinor, currency }) {
  const accounts = await ensureMerchantAccounts(client, merchantId, currency);
  return postJournal(client, {
    merchantId,
    sourceType: 'refund',
    sourceId: refundId,
    journalType: 'refund_compensation',
    description: `Compensating ledger entry for refund ${refundId}`,
    currency,
    lines: [
      { accountId: accounts.MERCHANT_PAYABLE, debitMinor: amountMinor, creditMinor: 0, currency },
      { accountId: accounts.CLEARING_ASSET, debitMinor: 0, creditMinor: amountMinor, currency },
    ],
  });
}

export async function postSettlementJournal(client, { merchantId, settlementBatchId, netMinor, currency }) {
  const accounts = await ensureMerchantAccounts(client, merchantId, currency);
  return postJournal(client, {
    merchantId,
    sourceType: 'settlement',
    sourceId: settlementBatchId,
    journalType: 'settlement_payout',
    description: `Simulated T+1 settlement payout for batch ${settlementBatchId}`,
    currency,
    lines: [
      { accountId: accounts.MERCHANT_PAYABLE, debitMinor: netMinor, creditMinor: 0, currency },
      { accountId: accounts.SETTLEMENT_CLEARING, debitMinor: 0, creditMinor: netMinor, currency },
    ],
  });
}
