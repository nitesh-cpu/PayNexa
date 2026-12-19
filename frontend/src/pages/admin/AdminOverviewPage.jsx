import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatMoney, formatUtcDate } from '../../lib/api.js';

export function AdminOverviewPage() {
  const [overview, setOverview] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([apiRequest('/admin/overview'), apiRequest('/admin/health')])
      .then(([ov, hl]) => {
        setOverview(ov);
        setHealth(hl);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-slate-400">Loading platform overview...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-950 border border-rose-800 text-rose-200 rounded-lg text-sm">{error}</div>;

  const m = overview?.metrics || {};

  const kpis = [
    { label: 'Total / Active Merchants', value: `${m.total_merchants ?? 0} / ${m.active_merchants ?? 0}`, sub: 'Registered on PayNexa' },
    { label: 'Platform Payment Volume', value: formatMoney(m.total_volume_minor, 'INR'), sub: `${m.total_txns ?? 0} captured transactions` },
    { label: 'Attempts (OK / Failed)', value: `${m.succeeded_attempts ?? 0} / ${m.failed_attempts ?? 0}`, sub: `${m.pending_attempts ?? 0} pending/unknown` },
    { label: 'Pending Settlements', value: formatMoney(m.pending_settlement_minor, 'INR'), sub: `${m.pending_settlements ?? 0} batches pending` },
    { label: 'Open Recon Exceptions', value: m.open_recon_exceptions ?? 0, sub: 'Requires ops review', warn: m.open_recon_exceptions > 0 },
    { label: 'Active Risk Alerts', value: m.active_risk_alerts ?? 0, sub: 'Open rule/ML alerts', warn: m.active_risk_alerts > 0 },
    { label: 'Failed Webhook Deliveries', value: m.failed_webhook_deliveries ?? 0, sub: 'Retrying or dead-letter', warn: m.failed_webhook_deliveries > 0 },
    { label: 'Worker / Outbox Status', value: `${m.pending_outbox ?? 0} queued`, sub: `DB: ok • Redis: ${health?.redis_status || 'unknown'}` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Platform Overview</h1>
          <p className="text-sm text-slate-400 mt-0.5">Real-time platform-wide operations, risk, and worker health</p>
        </div>
        <Link
          to="/admin/merchants"
          className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-4 py-2 rounded-md"
        >
          Manage Merchants →
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="bg-slate-900 border border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-400 uppercase tracking-wider">{k.label}</div>
            <div className={`text-2xl font-bold mt-2 font-mono ${k.warn ? 'text-amber-400' : 'text-white'}`}>
              {k.value}
            </div>
            <div className="text-xs text-slate-400 mt-1">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">Recent Platform Activity</h2>
          <Link to="/admin/audit-logs" className="text-xs text-indigo-400 hover:underline">View Full Audit Log →</Link>
        </div>
        {(overview?.recent_activity || []).length === 0 ? (
          <p className="text-xs text-slate-400">No recent audit activity recorded.</p>
        ) : (
          <div className="space-y-2">
            {overview.recent_activity.map((a) => (
              <div key={a.id} className="p-3 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono text-indigo-300">{a.action}</span>
                  <span className="text-slate-400 ml-2">({a.target_type})</span>
                </div>
                <div className="text-slate-400">
                  {a.actor_email || 'system'} • {formatUtcDate(a.created_at)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
