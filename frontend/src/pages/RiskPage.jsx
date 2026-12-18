import React, { useEffect, useState } from 'react';
import { apiRequest, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function RiskPage() {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);

  async function loadAlerts() {
    setLoading(true);
    try {
      const res = await apiRequest('/risk/alerts');
      setAlerts(res.alerts || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAlerts();
  }, []);

  async function handleReview(id, status) {
    await apiRequest(`/risk/alerts/${id}/review`, { method: 'POST', body: { status } });
    await loadAlerts();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Risk Monitoring & Advisory Alerts</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Deterministic risk rules + optional advisory ML anomaly scores. Never auto-blocks payments or modifies ledger.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Risk Alerts" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Rule</th>
                <th scope="col" className="px-4 py-3">Severity</th>
                <th scope="col" className="px-4 py-3">ML Advisory</th>
                <th scope="col" className="px-4 py-3">Explanation</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3 text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-500">Loading...</td></tr>
              ) : alerts.length === 0 ? (
                <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-500">No risk alerts triggered.</td></tr>
              ) : (
                alerts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono text-xs">{a.rule_id}</td>
                    <td className="px-4 py-3"><StatusBadge status={a.severity} /></td>
                    <td className="px-4 py-3 font-mono text-xs">{a.ml_score ?? 'N/A'}</td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-md">{a.explanation}</td>
                    <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {a.status === 'open' && (
                        <>
                          <button type="button" onClick={() => handleReview(a.id, 'acknowledged')} className="text-blue-600 hover:underline text-xs">Acknowledge</button>
                          <button type="button" onClick={() => handleReview(a.id, 'resolved')} className="text-emerald-700 hover:underline text-xs">Resolve</button>
                        </>
                      )}
                      {a.status !== 'open' && <span className="text-xs text-slate-400">{formatUtcDate(a.updated_at)}</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
