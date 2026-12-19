import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatMoney, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function DashboardPage({ activeRole = 'owner' }) {
  const [report, setReport] = useState(null);
  const [recentTxns, setRecentTxns] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [pendingSettlements, setPendingSettlements] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const canViewSettlements = activeRole === 'owner' || activeRole === 'finance_ops';
    Promise.all([
      apiRequest('/reports/summary?days=30'),
      apiRequest('/transactions?limit=5'),
      apiRequest('/risk/alerts'),
      canViewSettlements ? apiRequest('/settlements') : Promise.resolve({ settlements: [] }),
    ])
      .then(([repRes, txRes, alertRes, setRes]) => {
        setReport(repRes);
        setRecentTxns(txRes.transactions || []);
        setAlerts((alertRes.alerts || []).slice(0, 5));
        const pending = (setRes.settlements || []).filter((b) =>
          ['created', 'under_review', 'processing'].includes(b.status)
        ).length;
        setPendingSettlements(pending);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [activeRole]);

  if (loading) return <div className="text-sm text-slate-500">Loading merchant overview...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-50 text-rose-800 rounded-lg text-sm">{error}</div>;

  const s = report?.summary || {};
  const successRate =
    s.total_attempts > 0 ? Math.round((s.succeeded_attempts / s.total_attempts) * 100) : 0;

  const cards = [
    { label: 'Total Payment Volume', value: formatMoney(s.total_volume_minor, 'INR'), sub: `${s.total_count || 0} captured payments (30d)` },
    { label: 'Payment Success Rate', value: `${successRate}%`, sub: `${s.succeeded_attempts || 0} succeeded • ${s.failed_attempts || 0} failed` },
    { label: 'Refund Amount', value: formatMoney(s.total_refunded_minor, 'INR'), sub: `${s.refund_count || 0} succeeded refunds` },
    { label: 'Settlements', value: `${pendingSettlements} pending`, sub: `${formatMoney(s.total_settled_minor, 'INR')} settled (${s.paid_batches || 0} batches)` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Merchant Overview</h1>
          <p className="text-sm text-slate-600 mt-0.5">Simulated 30-day business and payment operations summary</p>
        </div>
        {(activeRole === 'owner' || activeRole === 'developer') && (
          <Link
            to="/orders/new"
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-md"
          >
            + Create Simulated Order
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <div key={c.label} className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">{c.label}</div>
            <div className="text-2xl font-bold text-slate-900 mt-2 font-mono">{c.value}</div>
            <div className="text-xs text-slate-600 mt-1">{c.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Transactions</h2>
            <Link to="/transactions" className="text-xs font-medium text-blue-600 hover:underline">View All →</Link>
          </div>
          {recentTxns.length === 0 ? (
            <p className="text-xs text-slate-500">No recent transactions.</p>
          ) : (
            <div className="space-y-2">
              {recentTxns.map((t) => (
                <Link
                  key={t.id}
                  to={`/transactions/${t.id}`}
                  className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs"
                >
                  <div>
                    <div className="font-mono font-medium text-slate-900">{t.merchant_order_ref}</div>
                    <div className="text-slate-500">{t.payment_method.toUpperCase()} • {formatUtcDate(t.succeeded_at)}</div>
                  </div>
                  <div className="text-right space-y-1">
                    <div className="font-mono font-semibold text-slate-900">{formatMoney(t.amount_minor, t.currency)}</div>
                    <StatusBadge status={t.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Relevant Risk Alerts ({s.open_risk_alerts || 0} open)</h2>
            <Link to="/risk" className="text-xs font-medium text-blue-600 hover:underline">Review Alerts →</Link>
          </div>
          {alerts.length === 0 ? (
            <p className="text-xs text-slate-500">No risk alerts triggered.</p>
          ) : (
            <div className="space-y-2">
              {alerts.map((a) => (
                <div key={a.id} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
                  <div className="min-w-0 pr-3">
                    <div className="font-mono font-semibold text-slate-900">{a.rule_id}</div>
                    <div className="text-slate-600 truncate">{a.explanation}</div>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
