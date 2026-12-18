import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiRequest, formatMoney, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function TransactionDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [refundInr, setRefundInr] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundError, setRefundError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);

  async function loadDetail() {
    setLoading(true);
    try {
      const res = await apiRequest(`/payments/${id}`);
      setData(res);
      const remaining = (Number(res.transaction.amount_minor) - Number(res.transaction.refunded_minor)) / 100;
      setRefundInr(remaining > 0 ? remaining.toFixed(2) : '');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetail();
  }, [id]);

  async function handleRefund(e) {
    e.preventDefault();
    setRefundError('');
    const amountMinor = Math.round(parseFloat(refundInr) * 100);
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
      setRefundError('Enter a valid positive refund amount.');
      return;
    }
    if (!window.confirm(`Confirm simulated refund of ${formatMoney(amountMinor, 'INR')}? This will post a compensating ledger entry.`)) {
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest(`/payments/${id}/refunds`, {
        method: 'POST',
        headers: { 'Idempotency-Key': `ref_${id}_${Date.now()}` },
        body: { amount_minor: amountMinor, reason: refundReason, scenario: 'success' },
      });
      setRefundReason('');
      await loadDetail();
    } catch (err) {
      setRefundError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="text-sm text-slate-500">Loading transaction timeline...</div>;
  if (!data) return <div className="text-sm text-rose-700">Transaction not found.</div>;

  const { transaction: t, attempts, refunds, ledger_journals: journals, webhook_events: webhooks } = data;
  const remainingMinor = Number(t.amount_minor) - Number(t.refunded_minor);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/transactions" className="text-xs text-blue-600 hover:underline">← Back to Transactions</Link>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">Transaction Detail</h1>
          <p className="text-xs font-mono text-slate-500">{t.id}</p>
        </div>
        <StatusBadge status={t.status} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Attempts Timeline */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Payment Attempts</h2>
            <div className="space-y-2">
              {attempts.map((a) => (
                <div key={a.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold">Attempt #{a.attempt_no} ({a.payment_method.toUpperCase()})</div>
                    <div className="font-mono text-slate-500">Provider Ref: {a.provider_reference || 'N/A'}</div>
                    {a.failure_reason && <div className="text-rose-700 mt-0.5">{a.failure_reason}</div>}
                  </div>
                  <StatusBadge status={a.status} />
                </div>
              ))}
            </div>
          </section>

          {/* Double-Entry Ledger Journals */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Double-Entry Ledger Journals</h2>
            <div className="space-y-3">
              {journals.map((j) => (
                <div key={j.id} className="p-3 rounded-lg border border-slate-200 text-xs">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-semibold uppercase">{j.journal_type}</span>
                    <StatusBadge status={j.status} />
                  </div>
                  <div className="space-y-1 font-mono">
                    {j.entries.map((e) => (
                      <div key={e.id} className="flex justify-between text-slate-700">
                        <span>{e.debit_minor > 0 ? 'DR' : 'CR'} Account {e.account_id.slice(0, 8)}</span>
                        <span>{formatMoney(e.debit_minor || e.credit_minor, e.currency)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Webhook Events */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Webhook Events</h2>
            {webhooks.length === 0 ? (
              <p className="text-xs text-slate-500">No webhook events recorded for this transaction.</p>
            ) : (
              <div className="space-y-2">
                {webhooks.map((w, idx) => (
                  <div key={`${w.id}-${idx}`} className="flex items-center justify-between text-xs p-2.5 bg-slate-50 rounded border border-slate-200">
                    <span className="font-mono">{w.event_type}</span>
                    <StatusBadge status={w.status || 'queued'} />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Refund Box */}
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Summary & Refund</h2>
            <div className="text-xs space-y-1.5">
              <div className="flex justify-between"><span>Captured:</span><span className="font-mono font-semibold">{formatMoney(t.amount_minor, t.currency)}</span></div>
              <div className="flex justify-between"><span>Refunded:</span><span className="font-mono">{formatMoney(t.refunded_minor, t.currency)}</span></div>
              <div className="flex justify-between border-t pt-1.5"><span>Remaining:</span><span className="font-mono font-semibold">{formatMoney(remainingMinor, t.currency)}</span></div>
            </div>

            {remainingMinor > 0 && (
              <form onSubmit={handleRefund} className="space-y-3 pt-3 border-t border-slate-200">
                {refundError && <div role="alert" className="p-2 bg-rose-50 text-rose-800 rounded text-xs">{refundError}</div>}
                <div>
                  <label htmlFor="refAmt" className="block text-xs font-medium text-slate-700 mb-1">Refund Amount (INR)</label>
                  <input
                    id="refAmt"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={(remainingMinor / 100).toFixed(2)}
                    required
                    value={refundInr}
                    onChange={(e) => setRefundInr(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="refReason" className="block text-xs font-medium text-slate-700 mb-1">Reason</label>
                  <input
                    id="refReason"
                    type="text"
                    required
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="Customer requested cancellation"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold py-2 px-3 rounded-md"
                >
                  {submitting ? 'Processing Refund...' : 'Issue Simulated Refund'}
                </button>
              </form>
            )}

            {refunds.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-slate-700">Refund History</div>
                {refunds.map((r) => (
                  <div key={r.id} className="text-xs flex items-center justify-between p-2 bg-slate-50 rounded">
                    <div>
                      <div className="font-mono font-medium">{formatMoney(r.amount_minor, r.currency)}</div>
                      <div className="text-[11px] text-slate-500">{formatUtcDate(r.created_at)}</div>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
