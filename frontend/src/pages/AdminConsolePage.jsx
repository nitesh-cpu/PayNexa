import React, { useEffect, useState } from 'react';
import { apiRequest, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function AdminConsolePage() {
  const [health, setHealth] = useState(null);
  const [merchants, setMerchants] = useState([]);
  const [exceptions, setExceptions] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [scenario, setScenario] = useState('auto');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function loadAll() {
    setError('');
    try {
      const [h, m, ex, aud] = await Promise.all([
        apiRequest('/admin/health'),
        apiRequest('/admin/merchants'),
        apiRequest('/reconciliation-exceptions'),
        apiRequest('/admin/audit-logs'),
      ]);
      setHealth(h);
      setScenario(h.simulator?.default_scenario || 'auto');
      setMerchants(m.merchants || []);
      setExceptions(ex.exceptions || []);
      setAuditLogs(aud.audit_logs || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleUpdateSimulator(e) {
    e.preventDefault();
    await apiRequest('/admin/simulator', {
      method: 'PUT',
      body: { default_scenario: scenario, latency_ms: 80 },
    });
    setMsg(`Simulator default scenario updated to "${scenario}".`);
    await loadAll();
  }

  async function handleRunRecon() {
    const res = await apiRequest('/reconciliation-runs', { method: 'POST', body: {} });
    setMsg(`Reconciliation run completed: ${res.run.matched_count} matched, ${res.run.exception_count} exceptions.`);
    await loadAll();
  }

  async function handleResolveException(id) {
    const note = window.prompt('Enter authorized resolution note (min 5 chars):', 'Verified against simulator log and resolved.');
    if (!note || note.trim().length < 5) return;
    await apiRequest(`/reconciliation-exceptions/${id}/resolve`, {
      method: 'POST',
      body: { status: 'resolved', resolution_note: note },
    });
    await loadAll();
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">PayNexa Admin & Operations Console</h1>
          <p className="text-sm text-slate-400 mt-0.5">Dark-theme operations control plane: simulator, reconciliation & audit logs</p>
        </div>
        <button
          type="button"
          onClick={handleRunRecon}
          className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-4 py-2 rounded-md"
        >
          Run Reconciliation Now
        </button>
      </div>

      {error && <div role="alert" className="p-3 bg-rose-950 border border-rose-800 text-rose-200 rounded-md text-sm">{error}</div>}
      {msg && <div className="p-3 bg-indigo-950 border border-indigo-800 text-indigo-200 rounded-md text-sm">{msg}</div>}

      {/* Health & Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-200">Platform & Queue Health</h2>
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="p-3 bg-slate-950 rounded border border-slate-800">
              <div className="text-slate-400">Pending Outbox</div>
              <div className="text-xl font-bold font-mono mt-1">{health?.queues?.pending_outbox ?? 0}</div>
            </div>
            <div className="p-3 bg-slate-950 rounded border border-slate-800">
              <div className="text-slate-400">DLQ Webhooks</div>
              <div className="text-xl font-bold font-mono mt-1 text-rose-400">{health?.queues?.dead_letter_webhooks ?? 0}</div>
            </div>
            <div className="p-3 bg-slate-950 rounded border border-slate-800">
              <div className="text-slate-400">Open Recon Ex.</div>
              <div className="text-xl font-bold font-mono mt-1 text-amber-400">{health?.queues?.open_recon_exceptions ?? 0}</div>
            </div>
          </div>
        </div>

        <form onSubmit={handleUpdateSimulator} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-200">Provider Simulator Control</h2>
          <div className="flex gap-3">
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              aria-label="Global simulator scenario"
              className="flex-1 rounded-md border border-slate-700 bg-slate-950 text-slate-100 px-3 py-2 text-sm"
            >
              <option value="auto">Auto (Success unless checkout overrides)</option>
              <option value="success">Force Success</option>
              <option value="decline">Force Decline</option>
              <option value="pending">Force Pending</option>
              <option value="timeout">Force Timeout</option>
              <option value="provider_downtime">Force Provider Downtime</option>
            </select>
            <button type="submit" className="bg-slate-800 hover:bg-slate-700 text-white px-4 py-2 rounded-md text-sm font-medium">
              Apply
            </button>
          </div>
        </form>
      </div>

      {/* Reconciliation Exceptions */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-200">Reconciliation Exception Queue</h2>
        {exceptions.length === 0 ? (
          <p className="text-xs text-slate-400">No reconciliation exceptions detected.</p>
        ) : (
          <div className="space-y-2">
            {exceptions.map((ex) => (
              <div key={ex.id} className="p-3 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between text-xs">
                <div>
                  <div className="font-mono font-semibold text-amber-300">{ex.exception_type} ({ex.severity})</div>
                  <div className="text-slate-400 mt-0.5">{ex.related_refs?.detail || JSON.stringify(ex.related_refs)}</div>
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge status={ex.status} />
                  {ex.status === 'open' && (
                    <button type="button" onClick={() => handleResolveException(ex.id)} className="text-indigo-400 hover:underline">
                      Resolve
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Merchants & Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-200">Merchants ({merchants.length})</h2>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {merchants.map((m) => (
              <div key={m.id} className="p-2.5 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
                <div>
                  <div className="font-medium text-slate-100">{m.business_name}</div>
                  <div className="text-slate-400 font-mono">{m.owner_email} • {m.settlement_cycle}</div>
                </div>
                <StatusBadge status={m.status} />
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-200">Append-Only Audit Trail</h2>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {auditLogs.map((a) => (
              <div key={a.id} className="p-2.5 bg-slate-950 border border-slate-800 rounded text-xs">
                <div className="flex justify-between font-mono text-slate-300">
                  <span>{a.action}</span>
                  <span className="text-slate-500">{formatUtcDate(a.created_at)}</span>
                </div>
                <div className="text-slate-400 mt-0.5">{a.actor_email || a.actor_type} → {a.target_type}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
