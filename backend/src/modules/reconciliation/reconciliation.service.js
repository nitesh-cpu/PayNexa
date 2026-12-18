import { withTransaction } from '../../db/pool.js';

/**
 * Pure reconciliation comparison helper for unit tests & runtime.
 */
export function classifyReconciliationDiscrepancy({ providerRecord, paynexaTxn, journal }) {
  if (providerRecord && !paynexaTxn) {
    return {
      exception_type: 'missing_provider_record',
      severity: 'high',
      detail: 'Provider record exists without matching PayNexa payment transaction.',
    };
  }
  if (paynexaTxn && !providerRecord) {
    return {
      exception_type: 'missing_provider_record',
      severity: 'high',
      detail: 'PayNexa payment transaction has no matching simulated provider record.',
    };
  }
  if (paynexaTxn && !journal) {
    return {
      exception_type: 'missing_ledger_entry',
      severity: 'critical',
      detail: 'PayNexa payment transaction is missing a posted double-entry ledger journal.',
    };
  }
  if (providerRecord && paynexaTxn && Number(providerRecord.amount_minor) !== Number(paynexaTxn.amount_minor)) {
    return {
      exception_type: 'amount_mismatch',
      severity: 'critical',
      detail: `Amount mismatch: provider=${providerRecord.amount_minor} vs paynexa=${paynexaTxn.amount_minor}`,
    };
  }
  if (providerRecord && paynexaTxn && providerRecord.status === 'failed' && paynexaTxn.status === 'succeeded') {
    return {
      exception_type: 'status_mismatch',
      severity: 'high',
      detail: 'Provider status is failed while PayNexa transaction is succeeded.',
    };
  }
  return null;
}

export async function executeReconciliationRun({ merchantId = null, periodStart, periodEnd }) {
  return withTransaction(async (client) => {
    const { rows: runRows } = await client.query(
      `INSERT INTO reconciliation_runs (merchant_id, period_start, period_end, status)
       VALUES ($1, $2, $3, 'running')
       RETURNING *`,
      [merchantId, periodStart, periodEnd]
    );
    const run = runRows[0];

    const merchantFilter = merchantId ? 'AND pt.merchant_id = $3' : '';
    const params = merchantId ? [periodStart, periodEnd, merchantId] : [periodStart, periodEnd];

    const { rows: txns } = await client.query(
      `SELECT pt.*, pa.provider_reference
       FROM payment_transactions pt
       JOIN payment_attempts pa ON pa.id = pt.payment_attempt_id
       WHERE pt.succeeded_at >= $1 AND pt.succeeded_at <= $2 ${merchantFilter}`,
      params
    );

    const { rows: providerRecords } = await client.query(
      `SELECT * FROM simulator_provider_records
       WHERE record_type = 'payment' AND created_at >= $1 AND created_at <= $2
       ${merchantId ? 'AND merchant_id = $3' : ''}`,
      params
    );

    const { rows: journals } = await client.query(
      `SELECT * FROM ledger_journals
       WHERE source_type = 'payment' AND status = 'posted' AND posted_at >= $1 AND posted_at <= $2
       ${merchantId ? 'AND merchant_id = $3' : ''}`,
      params
    );

    const providerByRef = new Map();
    for (const pr of providerRecords) {
      providerByRef.set(pr.provider_reference, pr);
    }

    const journalBySourceId = new Map();
    for (const j of journals) {
      journalBySourceId.set(j.source_id, j);
    }

    let matchedCount = 0;
    let exceptionCount = 0;
    const seenProviderRefs = new Set();

    for (const txn of txns) {
      const pr = txn.provider_reference ? providerByRef.get(txn.provider_reference) : null;
      if (txn.provider_reference) seenProviderRefs.add(txn.provider_reference);
      const journal = journalBySourceId.get(txn.id) || null;

      const discrepancy = classifyReconciliationDiscrepancy({
        providerRecord: pr,
        paynexaTxn: txn,
        journal,
      });

      if (discrepancy) {
        exceptionCount += 1;
        await client.query(
          `INSERT INTO reconciliation_exceptions (run_id, merchant_id, exception_type, severity, related_refs, status)
           VALUES ($1, $2, $3, $4, $5, 'open')`,
          [
            run.id,
            txn.merchant_id,
            discrepancy.exception_type,
            discrepancy.severity,
            JSON.stringify({
              payment_transaction_id: txn.id,
              order_id: txn.order_id,
              provider_reference: txn.provider_reference,
              detail: discrepancy.detail,
            }),
          ]
        );
      } else {
        matchedCount += 1;
      }
    }

    // Check orphan provider records not matched to any PayNexa transaction
    for (const pr of providerRecords) {
      if (pr.status === 'succeeded' && !seenProviderRefs.has(pr.provider_reference)) {
        exceptionCount += 1;
        await client.query(
          `INSERT INTO reconciliation_exceptions (run_id, merchant_id, exception_type, severity, related_refs, status)
           VALUES ($1, $2, 'missing_provider_record', 'high', $3, 'open')`,
          [
            run.id,
            pr.merchant_id,
            JSON.stringify({
              provider_reference: pr.provider_reference,
              order_id: pr.order_id,
              amount_minor: Number(pr.amount_minor),
              detail: 'Orphan simulated provider record has no matching PayNexa payment transaction.',
            }),
          ]
        );
      }
    }

    const { rows: completedRows } = await client.query(
      `UPDATE reconciliation_runs
       SET status = 'completed', matched_count = $1, exception_count = $2, completed_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [matchedCount, exceptionCount, run.id]
    );

    return completedRows[0];
  });
}
