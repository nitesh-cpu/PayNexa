
import { withTransaction } from '../../db/pool.js';

function toBigInt(value) {
  return BigInt(value ?? 0);
}

function createDiscrepancy(exception_type, severity, detail) {
  return { exception_type, severity, detail };
}

/**
 * Validates a posted journal against the expected financial amount.
 */
export function classifyJournalDiscrepancy({ journal, expectedAmount, expectedCurrency }) {
  if (!journal) {
    return createDiscrepancy(
      'missing_ledger_entry',
      'critical',
      'A posted double-entry ledger journal is missing.'
    );
  }

  if (Number(journal.entry_count) === 0) {
    return createDiscrepancy(
      'missing_ledger_entry',
      'critical',
      'Posted ledger journal has no ledger entries.'
    );
  }

  const debit = toBigInt(journal.debit_total);
  const credit = toBigInt(journal.credit_total);
  const expected = toBigInt(expectedAmount);

  if (debit !== credit) {
    return createDiscrepancy(
      'amount_mismatch',
      'critical',
      `Ledger is unbalanced: debit=${debit} and credit=${credit}.`
    );
  }

  if (debit !== expected) {
    return createDiscrepancy(
      'amount_mismatch',
      'critical',
      `Ledger amount mismatch: expected=${expected}, actual=${debit}.`
    );
  }

  if (
    Number(journal.currency_count) !== 1 ||
    journal.ledger_currency !== expectedCurrency
  ) {
    return createDiscrepancy(
      'amount_mismatch',
      'critical',
      `Ledger currency mismatch: expected=${expectedCurrency}, actual=${journal.ledger_currency}.`
    );
  }

  return null;
}

/**
 * Pure payment reconciliation helper.
 * Kept exported for existing unit tests.
 */
export function classifyReconciliationDiscrepancy({
  providerRecord,
  paynexaTxn,
  journal,
}) {
  if (providerRecord && !paynexaTxn) {
    return createDiscrepancy(
      'missing_provider_record',
      'high',
      'Provider record exists without a matching PayNexa payment transaction.'
    );
  }

  if (paynexaTxn && !providerRecord) {
    return createDiscrepancy(
      'missing_provider_record',
      'high',
      'PayNexa payment transaction has no matching simulated provider record.'
    );
  }

  // No payment record exists on either side, so there is nothing to classify.
  if (!paynexaTxn) {
    return null;
  }

  if (providerRecord && paynexaTxn) {
    if (providerRecord.status !== 'succeeded') {
      return createDiscrepancy(
        'status_mismatch',
        'high',
        `Provider status is ${providerRecord.status} while PayNexa has recorded a successful payment.`
      );
    }

    if (
      toBigInt(providerRecord.amount_minor) !==
      toBigInt(paynexaTxn.amount_minor)
    ) {
      return createDiscrepancy(
        'amount_mismatch',
        'critical',
        `Amount mismatch: provider=${providerRecord.amount_minor}, PayNexa=${paynexaTxn.amount_minor}.`
      );
    }

    if (
      providerRecord.currency &&
      paynexaTxn.currency &&
      providerRecord.currency !== paynexaTxn.currency
    ) {
      return createDiscrepancy(
        'amount_mismatch',
        'critical',
        `Currency mismatch: provider=${providerRecord.currency}, PayNexa=${paynexaTxn.currency}.`
      );
    }
  }

  return classifyJournalDiscrepancy({
    journal,
    expectedAmount: paynexaTxn.amount_minor,
    expectedCurrency: paynexaTxn.currency,
  });
}

export function classifyRefundDiscrepancy({ refund, providerRecord, journal }) {
  if (refund.status === 'requested') {
    if (journal) {
      return createDiscrepancy(
        'status_mismatch',
        'high',
        'A posted ledger journal exists for a refund that has not entered the provider lifecycle.'
      );
    }
    return null;
  }

  if (refund.status === 'processing') {
    if (!providerRecord) {
      return createDiscrepancy(
        'missing_provider_record',
        'high',
        'Processing refund has no matching simulated provider record.'
      );
    }

    if (providerRecord.status !== 'pending') {
      return createDiscrepancy(
        'status_mismatch',
        'high',
        `Refund is processing in PayNexa but provider status is ${providerRecord.status}.`
      );
    }

    if (
      toBigInt(providerRecord.amount_minor) !== toBigInt(refund.amount_minor)
    ) {
      return createDiscrepancy(
        'amount_mismatch',
        'critical',
        'Provider refund amount does not match the PayNexa refund amount.'
      );
    }

    if (
      providerRecord.currency &&
      refund.currency &&
      providerRecord.currency !== refund.currency
    ) {
      return createDiscrepancy(
        'amount_mismatch',
        'critical',
        `Refund currency mismatch: provider=${providerRecord.currency}, PayNexa=${refund.currency}.`
      );
    }

    if (journal) {
      return createDiscrepancy(
        'status_mismatch',
        'high',
        'A ledger journal exists for a refund that is still processing.'
      );
    }

    // Processing refunds do not have a posted journal yet.
    return null;
  }

  if (refund.status === 'succeeded') {
    if (!providerRecord) {
      return createDiscrepancy(
        'missing_provider_record',
        'high',
        'Successful PayNexa refund has no matching simulated provider record.'
      );
    }

    if (providerRecord.status !== 'succeeded') {
      return createDiscrepancy(
        'status_mismatch',
        'high',
        `PayNexa refund succeeded but provider status is ${providerRecord.status}.`
      );
    }

    if (
      toBigInt(providerRecord.amount_minor) !== toBigInt(refund.amount_minor)
    ) {
      return createDiscrepancy(
        'amount_mismatch',
        'critical',
        'Provider refund amount does not match the PayNexa refund amount.'
      );
    }

    if (
      providerRecord.currency &&
      refund.currency &&
      providerRecord.currency !== refund.currency
    ) {
      return createDiscrepancy(
        'amount_mismatch',
        'critical',
        `Refund currency mismatch: provider=${providerRecord.currency}, PayNexa=${refund.currency}.`
      );
    }

    return classifyJournalDiscrepancy({
      journal,
      expectedAmount: refund.amount_minor,
      expectedCurrency: refund.currency,
    });
  }

  // Failed and cancelled refunds should not have a posted journal
  // or an active/successful provider refund record.
  if (
    ['failed', 'cancelled'].includes(refund.status) &&
    (journal || ['succeeded', 'pending'].includes(providerRecord?.status))
  ) {
    return createDiscrepancy(
      'status_mismatch',
      'high',
      `Refund is ${refund.status}, but a pending/successful provider record or posted ledger journal exists.`
    );
  }

  return null;
}

async function insertException(client, runId, merchantId, discrepancy, refs) {
  await client.query(
    `INSERT INTO reconciliation_exceptions
      (run_id, merchant_id, exception_type, severity, related_refs, status)
     VALUES ($1, $2, $3, $4, $5, 'open')`,
    [
      runId,
      merchantId,
      discrepancy.exception_type,
      discrepancy.severity,
      JSON.stringify({
        ...refs,
        detail: discrepancy.detail,
      }),
    ]
  );
}

function groupBySourceId(journals) {
  const groups = new Map();

  for (const journal of journals) {
    const key = `${journal.source_type}:${journal.source_id}`;

    if (!groups.has(key)) {
      groups.set(key, []);
    }

    groups.get(key).push(journal);
  }

  return groups;
}

function getPostedJournal(journalGroups, sourceType, sourceId) {
  const journals = journalGroups.get(`${sourceType}:${sourceId}`) || [];
  return journals[0] || null;
}

async function loadJournalGroups(client, paymentIds, refundIds) {
  const { rows } = await client.query(
    `SELECT
       lj.id,
       lj.source_type,
       lj.source_id,
       lj.status,
       lj.journal_type,
       COUNT(le.id)::int AS entry_count,
       COALESCE(SUM(le.debit_minor), 0)::text AS debit_total,
       COALESCE(SUM(le.credit_minor), 0)::text AS credit_total,
       COUNT(DISTINCT le.currency)::int AS currency_count,
       MIN(le.currency) AS ledger_currency
     FROM ledger_journals lj
     LEFT JOIN ledger_entries le ON le.journal_id = lj.id
     WHERE lj.status = 'posted'
       AND (
         (lj.source_type = 'payment' AND lj.source_id = ANY($1::uuid[]))
         OR
         (lj.source_type = 'refund' AND lj.source_id = ANY($2::uuid[]))
       )
     GROUP BY lj.id`,
    [paymentIds, refundIds]
  );

  return groupBySourceId(rows);
}

function getDuplicateJournalDiscrepancy(journalGroups, sourceType, sourceId) {
  const journals = journalGroups.get(`${sourceType}:${sourceId}`) || [];

  if (journals.length > 1) {
    return createDiscrepancy(
      'duplicate_record',
      'high',
      `Multiple posted ${sourceType} journals exist for the same source record.`
    );
  }

  return null;
}

export async function executeReconciliationRun({
  merchantId = null,
  periodStart,
  periodEnd,
}) {
  return withTransaction(async (client) => {
    const { rows: runRows } = await client.query(
      `INSERT INTO reconciliation_runs
        (merchant_id, period_start, period_end, status)
       VALUES ($1, $2, $3, 'running')
       RETURNING *`,
      [merchantId, periodStart, periodEnd]
    );

    const run = runRows[0];

    const merchantFilter = merchantId ? 'AND merchant_id = $3' : '';
    const periodParams = merchantId
      ? [periodStart, periodEnd, merchantId]
      : [periodStart, periodEnd];

    // 1. Fetch successful PayNexa payment transactions in the period.
    const { rows: payments } = await client.query(
      `SELECT pt.*, pa.provider_reference
       FROM payment_transactions pt
       JOIN payment_attempts pa ON pa.id = pt.payment_attempt_id
       WHERE pt.succeeded_at >= $1
         AND pt.succeeded_at <= $2
         ${merchantId ? 'AND pt.merchant_id = $3' : ''}`,
      periodParams
    );

    // 2. Fetch refunds created during the period.
    const { rows: refunds } = await client.query(
      `SELECT *
       FROM refunds
       WHERE created_at >= $1
         AND created_at <= $2
         ${merchantFilter}`,
      periodParams
    );

    const paymentReferences = payments
      .map((payment) => payment.provider_reference)
      .filter(Boolean);

    const refundReferences = refunds
      .map((refund) => refund.provider_refund_ref)
      .filter(Boolean);

    // 3. Fetch provider records either created in the period OR
    // referenced by a selected PayNexa payment/refund.
    // This prevents missing older pending records that later succeeded.
    const providerMerchantFilter = merchantId ? 'AND spr.merchant_id = $4' : '';

    const providerParams = merchantId
      ? [periodStart, periodEnd, paymentReferences, merchantId]
      : [periodStart, periodEnd, paymentReferences];

    const { rows: paymentProviderRecords } = await client.query(
      `SELECT spr.*,
       EXISTS (
         SELECT 1
         FROM payment_attempts pa
         JOIN payment_transactions pt
           ON pt.payment_attempt_id = pa.id
         WHERE pa.provider_reference = spr.provider_reference
           AND pt.merchant_id = spr.merchant_id
       ) AS has_matching_paynexa_record
FROM simulator_provider_records spr
WHERE spr.record_type = 'payment'
  AND (
    (spr.created_at >= $1 AND spr.created_at <= $2)
    OR spr.provider_reference = ANY($3::text[])
  )
  ${providerMerchantFilter}`,
      providerParams
    );

    const refundProviderParams = merchantId
      ? [periodStart, periodEnd, refundReferences, merchantId]
      : [periodStart, periodEnd, refundReferences];

    const { rows: refundProviderRecords } = await client.query(
      `SELECT spr.*,
       EXISTS (
         SELECT 1
         FROM refunds r
         WHERE r.provider_refund_ref = spr.provider_reference
           AND r.merchant_id = spr.merchant_id
       ) AS has_matching_paynexa_record
FROM simulator_provider_records spr
WHERE spr.record_type = 'refund'
  AND (
    (spr.created_at >= $1 AND spr.created_at <= $2)
    OR spr.provider_reference = ANY($3::text[])
  )
  ${providerMerchantFilter}`,
      refundProviderParams
    );

    // 4. Load journals for all selected source records.
    // Do not filter by posted_at: a valid journal may have been posted
    // outside the reconciliation period.
    const paymentIds = payments.map((payment) => payment.id);

    const refundIds = refunds.map((refund) => refund.id);

    const journalGroups = await loadJournalGroups(
      client,
      paymentIds,
      refundIds
    );

    const paymentProviderByRef = new Map(
      paymentProviderRecords.map((record) => [
        record.provider_reference,
        record,
      ])
    );

    const refundProviderByRef = new Map(
      refundProviderRecords.map((record) => [
        record.provider_reference,
        record,
      ])
    );

    let matchedCount = 0;
    let exceptionCount = 0;


    // 5. Reconcile payment transactions.
    for (const payment of payments) {
      const providerRecord = payment.provider_reference
        ? paymentProviderByRef.get(payment.provider_reference) || null
        : null;

      const duplicate = getDuplicateJournalDiscrepancy(
        journalGroups,
        'payment',
        payment.id
      );

      const journal = getPostedJournal(
        journalGroups,
        'payment',
        payment.id
      );

      const discrepancy =
        duplicate ||
        classifyReconciliationDiscrepancy({
          providerRecord,
          paynexaTxn: payment,
          journal,
        });

      if (discrepancy) {
        exceptionCount += 1;

        await insertException(
          client,
          run.id,
          payment.merchant_id,
          discrepancy,
          {
            payment_transaction_id: payment.id,
            order_id: payment.order_id,
            provider_reference: payment.provider_reference,
          }
        );
      } else {
        matchedCount += 1;
      }
    }

    // 6. Reconcile refunds.
    for (const refund of refunds) {

      const providerRecord = refund.provider_refund_ref
        ? refundProviderByRef.get(refund.provider_refund_ref) || null
        : null;

      const duplicate = getDuplicateJournalDiscrepancy(
        journalGroups,
        'refund',
        refund.id
      );

      const journal = getPostedJournal(
        journalGroups,
        'refund',
        refund.id
      );

      const discrepancy =
        duplicate ||
        classifyRefundDiscrepancy({
          refund,
          providerRecord,
          journal,
        });

      if (discrepancy) {
        exceptionCount += 1;

        await insertException(
          client,
          run.id,
          refund.merchant_id,
          discrepancy,
          {
            refund_id: refund.id,
            payment_transaction_id: refund.payment_transaction_id,
            provider_refund_ref: refund.provider_refund_ref,
          }
        );
      } else {
        matchedCount += 1;
      }
    }

    // 7. Find orphan successful payment provider records created in the period.
    for (const record of paymentProviderRecords) {
      const createdInPeriod =
        new Date(record.created_at) >= new Date(periodStart) &&
        new Date(record.created_at) <= new Date(periodEnd);

      if (
        createdInPeriod &&
        record.status === 'succeeded' &&
        !record.has_matching_paynexa_record
      ) {
        exceptionCount += 1;

        await insertException(
          client,
          run.id,
          record.merchant_id,
          createDiscrepancy(
            'missing_provider_record',
            'high',
            'Orphan successful provider payment has no matching PayNexa transaction.'
          ),
          {
            provider_reference: record.provider_reference,
            order_id: record.order_id,
            amount_minor: String(record.amount_minor),
            currency: record.currency,
          }
        );
      }
    }

    // 8. Find orphan successful refund provider records created in the period.
    for (const record of refundProviderRecords) {
      const createdInPeriod =
        new Date(record.created_at) >= new Date(periodStart) &&
        new Date(record.created_at) <= new Date(periodEnd);

      if (
        createdInPeriod &&
        record.status === 'succeeded' &&
        !record.has_matching_paynexa_record
      ) {
        exceptionCount += 1;

        await insertException(
          client,
          run.id,
          record.merchant_id,
          createDiscrepancy(
            'missing_provider_record',
            'high',
            'Orphan successful provider refund has no matching PayNexa refund.'
          ),
          {
            provider_reference: record.provider_reference,
            order_id: record.order_id,
            amount_minor: String(record.amount_minor),
            currency: record.currency,
          }
        );
      }
    }

    // 9. Complete the reconciliation run.
    const { rows: completedRows } = await client.query(
      `UPDATE reconciliation_runs
       SET status = 'completed',
           matched_count = $1,
           exception_count = $2,
           completed_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [matchedCount, exceptionCount, run.id]
    );

    return completedRows[0];
  });
}
