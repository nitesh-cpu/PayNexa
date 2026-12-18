import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatMoney } from '../lib/api.js';

export function DashboardPage() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/reports/summary?days=30')
      .then(setReport)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-slate-500">Loading merchant overview...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-50 text-rose-800 rounded-lg text-sm">{error}</div>;

  const s = report?.summary || {};
  const successRate =
    s.total_attempts > 0 ? Math.round((s.succeeded_attempts / s.total_attempts) * 100) : 0;

  const cards = [
    { label: 'Simulated Volume (30d)', value: formatMoney(s.total_volume_minor, 'INR'), sub: `${s.total_count || 0} captured payments` },
    { label: 'Attempt Success Rate', value: `${successRate}%`, sub: `${s.succeeded_attempts || 0} ok / ${s.failed_attempts || 0} failed / ${s.pending_attempts || 0} pending` },
    { label: 'Refunds Issued', value: formatMoney(s.total_refunded_minor, 'INR'), sub: `${s.refund_count || 0} succeeded refunds` },
    { label: 'Simulated Settlements', value: formatMoney(s.total_settled_minor, 'INR'), sub: `${s.paid_batches || 0} paid batches (T+1)` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Merchant Overview</h1>
          <p className="text-sm text-slate-600 mt-0.5">Simulated 30-day payment operations summary</p>
        </div>
        <Link
          to="/orders/new"
          className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-md"
        >
          + Create Simulated Order
        </Link>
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

      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Open Risk Alerts</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Advisory deterministic rules & optional ML anomaly scores (never auto-blocks payments).
          </p>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-2xl font-bold font-mono text-amber-700">{s.open_risk_alerts || 0}</span>
          <Link to="/risk" className="text-sm font-medium text-blue-600 hover:underline">
            Review Alerts →
          </Link>
        </div>
      </div>
    </div>
  );
}
