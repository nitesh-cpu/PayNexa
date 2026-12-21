
import crypto from 'node:crypto';
import { withTransaction } from '../../db/pool.js';
import { postSettlementJournal } from '../ledger/ledger.service.js';
import { insertOutboxEvent } from '../outbox/outbox.service.js';

/**
 * Pure settlement calculation helper for unit testing & reproducibility.
 * Approved decision: T+1 default, 0% fee (gross - refunds - fees + adjustments = net).
 */
export function computeSettlementTotals({ payments = [], refunds = [], feeBps = 0 }) {
  const grossMinor = payments.reduce((sum, p) => sum + Number(p.amount_minor), 0);
  const refundsMinor = refunds.reduce((sum, r) => sum + Number(r.amount_minor), 0);
  const feesMinor = Math.round((grossMinor * Number(feeBps || 0)) / 10000);
  const adjustmentsMinor = 0;
  const netMinor = grossMinor - refundsMinor - feesMinor + adjustmentsMinor;

  return {
    grossMinor,
    refundsMinor,
    feesMinor,
    adjustmentsMinor,
    netMinor,
  };
}

export async function runSettlementForMerchant(
  {
    merchantId,
    periodStart,
    periodEnd,
    scenario = 'paid_simulated',
  },
  dependencies = {}
) {
  const transaction = dependencies.withTransaction ?? withTransaction;
  const settlementJournal =
    dependencies.postSettlementJournal ?? postSettlementJournal;
  const outboxEvent =
    dependencies.insertOutboxEvent ?? insertOutboxEvent;

  return transaction(async (client) => {
    const { rows: mRows } = await client.query(
      'SELECT id, settlement_cycle, fee_bps, default_currency FROM merchants WHERE id = $1 FOR UPDATE',
      [merchantId]
    );

    if (mRows.length === 0) return null;

    const merchant = mRows[0];

    // Eligible successful payments not yet in an active settlement batch
    const { rows: eligiblePayments } = await client.query(
      `SELECT pt.*
       FROM payment_transactions pt
       WHERE pt.merchant_id = $1
         AND pt.succeeded_at >= $2
         AND pt.succeeded_at <= $3
         AND NOT EXISTS (
           SELECT 1 FROM settlement_items si
           WHERE si.source_type = 'payment_transaction' AND si.source_id = pt.id AND si.is_active = TRUE
         )
       FOR UPDATE`,
      [merchantId, periodStart, periodEnd]
    );

    // Eligible succeeded refunds not yet in an active settlement batch
    const { rows: eligibleRefunds } = await client.query(
      `SELECT r.*
       FROM refunds r
       WHERE r.merchant_id = $1
         AND r.status = 'succeeded'
         AND r.created_at >= $2
         AND r.created_at <= $3
         AND NOT EXISTS (
           SELECT 1 FROM settlement_items si
           WHERE si.source_type = 'refund' AND si.source_id = r.id AND si.is_active = TRUE
         )
       FOR UPDATE`,
      [merchantId, periodStart, periodEnd]
    );

    if (eligiblePayments.length === 0 && eligibleRefunds.length === 0) {
      return {
        created: false,
        reason: 'No eligible unsettled transactions or refunds in period.',
      };
    }

    const totals = computeSettlementTotals({
      payments: eligiblePayments,
      refunds: eligibleRefunds,
      feeBps: merchant.fee_bps,
    });

    const finalStatus =
      scenario === 'failed'
        ? 'failed'
        : scenario === 'delayed' || totals.netMinor <= 0
          ? 'under_review'
          : 'paid_simulated';

    const payoutRef =
      finalStatus === 'paid_simulated'
        ? `sim_set_${crypto.randomBytes(6).toString('hex')}`
        : null;

    const { rows: batchRows } = await client.query(
      `INSERT INTO settlement_batches (
         merchant_id, period_start, period_end, settlement_cycle, status,
         gross_minor, refunds_minor, fees_minor, adjustments_minor, net_minor,
         currency, rule_version, provider_payout_ref
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'v1.0', $12)
       RETURNING *`,
      [
        merchantId,
        periodStart,
        periodEnd,
        merchant.settlement_cycle,
        finalStatus,
        totals.grossMinor,
        totals.refundsMinor,
        totals.feesMinor,
        totals.adjustmentsMinor,
        totals.netMinor,
        merchant.default_currency,
        payoutRef,
      ]
    );

    const batch = batchRows[0];

    const isActive = finalStatus !== 'failed' && finalStatus !== 'cancelled';

    for (const p of eligiblePayments) {
      await client.query(
        `INSERT INTO settlement_items (settlement_batch_id, merchant_id, source_type, source_id, amount_minor, item_type, is_active)
         VALUES ($1, $2, 'payment_transaction', $3, $4, 'credit', $5)`,
        [batch.id, merchantId, p.id, p.amount_minor, isActive]
      );
    }

    for (const r of eligibleRefunds) {
      await client.query(
        `INSERT INTO settlement_items (settlement_batch_id, merchant_id, source_type, source_id, amount_minor, item_type, is_active)
         VALUES ($1, $2, 'refund', $3, $4, 'debit', $5)`,
        [batch.id, merchantId, r.id, -Math.abs(Number(r.amount_minor)), isActive]
      );
    }

    if (finalStatus === 'paid_simulated') {
      await settlementJournal(client, {
        merchantId,
        settlementBatchId: batch.id,
        netMinor: totals.netMinor,
        currency: merchant.default_currency,
      });
    }

    await outboxEvent(client, {
      merchantId,
      aggregateType: 'settlement_batch',
      aggregateId: batch.id,
      eventType: `settlement.${finalStatus}`,
      payload: {
        settlement_batch_id: batch.id,
        gross_minor: totals.grossMinor,
        refunds_minor: totals.refundsMinor,
        fees_minor: totals.feesMinor,
        net_minor: totals.netMinor,
        currency: merchant.default_currency,
        simulated: true,
      },
    });

    return { created: true, batch };
  });
}
