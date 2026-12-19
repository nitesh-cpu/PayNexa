import React, { useEffect, useState } from 'react';
import { apiRequest, formatMoney, formatUtcDate } from '../../lib/api.js';
import { StatusBadge } from '../../components/StatusBadge.jsx';

export function AdminHealthPage() {
  const [health, setHealth] = useState(null);
  const [scenario, setScenario] = useState('auto');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function load() {
    const h = await apiRequest('/admin/health');
    setHealth(h);
    setScenario(h.simulator?.default_scenario || 'auto');
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function handleUpdateSimulator(e) {
    e.preventDefault();
    setMsg('');
    await apiRequest('/admin/simulator', { method: 'PUT', body: { default_scenario: scenario, latency_ms: 80 } });
    setMsg(`Simulator default scenario updated to "${scenario}".`);
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">System Health & Simulator Control</h1>
        <p className="text-sm text-slate-400 mt-0.5">Live PostgreSQL, Redis, queue backlog, and provider simulator state</p>
      </div>
      {error && <div role="alert" className="p-3 bg-rose-950 border border-rose-800 text-rose-200 rounded-md text-sm">{error}</div>}
      {msg && <div className="p-3 bg-indigo-950 border border-indigo-800 text-indigo-200 rounded-md text-sm">{msg}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <div className="text-slate-400">PostgreSQL</div>
          <div className="text-lg font-bold font-mono text-emerald-400 mt-1">{health?.status || 'checking'}</div>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <div className="text-slate-400">Redis Status</div>
          <div className="text-lg font-bold font-mono text-white mt-1">{health?.redis_status || 'unknown'}</div>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <div className="text-slate-400">Pending Outbox</div>
          <div className="text-lg font-bold font-mono text-white mt-1">{health?.queues?.pending_outbox ?? 0}</div>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <div className="text-slate-400">DLQ Webhooks</div>
          <div className="text-lg font-bold font-mono text-rose-400 mt-1">{health?.queues?.dead_letter_webhooks ?? 0}</div>
        </div>
      </div>

      <form onSubmit={handleUpdateSimulator} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3 max-w-xl">
        <h2 className="text-sm font-semibold text-slate-200">Global Provider Simulator Control</h2>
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
          <button type="submit" className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-md text-sm font-medium">
            Apply
          </button>
        </div>
      </form>
    </div>
  );
}

export function AdminTransactionsPage() {
  const [txns, setTxns] = useState([]);
  useEffect(() => {
    apiRequest('/admin/transactions').then((r) => setTxns(r.transactions || []));
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Global Transactions</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Global Transactions" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-950 border-b border-slate-800 text-xs font-semibold text-slate-400 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Merchant</th>
                <th scope="col" className="px-4 py-3">Order Ref</th>
                <th scope="col" className="px-4 py-3">Amount</th>
                <th scope="col" className="px-4 py-3">Method</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {txns.length === 0 ? <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-400">No transactions.</td></tr> : txns.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3 text-white">{t.business_name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-300">{t.merchant_order_ref}</td>
                  <td className="px-4 py-3 font-mono text-white">{formatMoney(t.amount_minor, t.currency)}</td>
                  <td className="px-4 py-3 uppercase text-xs text-slate-300">{t.payment_method}</td>
                  <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                  <td className="px-4 py-3 text-xs text-slate-400">{formatUtcDate(t.succeeded_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminRefundsPage() {
  const [refunds, setRefunds] = useState([]);
  useEffect(() => {
    apiRequest('/admin/refunds').then((r) => setRefunds(r.refunds || []));
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Refund Monitoring</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Platform Refunds" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-950 border-b border-slate-800 text-xs font-semibold text-slate-400 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Merchant</th>
                <th scope="col" className="px-4 py-3">Order Ref</th>
                <th scope="col" className="px-4 py-3">Amount</th>
                <th scope="col" className="px-4 py-3">Reason</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {refunds.length === 0 ? <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-400">No refunds.</td></tr> : refunds.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3 text-white">{r.business_name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-300">{r.merchant_order_ref}</td>
                  <td className="px-4 py-3 font-mono text-white">{formatMoney(r.amount_minor, r.currency)}</td>
                  <td className="px-4 py-3 text-xs text-slate-300">{r.reason}</td>
                  <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                  <td className="px-4 py-3 text-xs text-slate-400">{formatUtcDate(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminSettlementsPage() {
  const [batches, setBatches] = useState([]);
  useEffect(() => {
    apiRequest('/admin/settlements').then((r) => setBatches(r.settlements || []));
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Platform Settlements</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Platform Settlements" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-950 border-b border-slate-800 text-xs font-semibold text-slate-400 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Merchant</th>
                <th scope="col" className="px-4 py-3">Cycle</th>
                <th scope="col" className="px-4 py-3">Gross</th>
                <th scope="col" className="px-4 py-3">Refunds</th>
                <th scope="col" className="px-4 py-3">Net</th>
                <th scope="col" className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {batches.length === 0 ? <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-400">No settlement batches.</td></tr> : batches.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3 text-white">{b.business_name}</td>
                  <td className="px-4 py-3 text-xs text-slate-300">{b.settlement_cycle}</td>
                  <td className="px-4 py-3 font-mono text-slate-200">{formatMoney(b.gross_minor, b.currency)}</td>
                  <td className="px-4 py-3 font-mono text-rose-400">{formatMoney(b.refunds_minor, b.currency)}</td>
                  <td className="px-4 py-3 font-mono text-white font-semibold">{formatMoney(b.net_minor, b.currency)}</td>
                  <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminReconciliationPage() {
  const [exceptions, setExceptions] = useState([]);
  const [runs, setRuns] = useState([]);
  const [msg, setMsg] = useState('');

  async function load() {
    const [ex, rn] = await Promise.all([
      apiRequest('/reconciliation-exceptions'),
      apiRequest('/reconciliation-runs'),
    ]);
    setExceptions(ex.exceptions || []);
    setRuns(rn.runs || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleRun() {
    const res = await apiRequest('/reconciliation-runs', { method: 'POST', body: {} });
    setMsg(`Reconciliation run completed: ${res.run.matched_count} matched, ${res.run.exception_count} exceptions.`);
    await load();
  }

  async function handleResolve(id) {
    const note = window.prompt('Enter authorized resolution note (min 5 chars):', 'Verified against simulator statement.');
    if (!note || note.trim().length < 5) return;
    await apiRequest(`/reconciliation-exceptions/${id}/resolve`, {
      method: 'POST',
      body: { status: 'resolved', resolution_note: note.trim() },
    });
    await load();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Reconciliation Center</h1>
        <button type="button" onClick={handleRun} className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-4 py-2 rounded-md">
          Run Reconciliation Now
        </button>
      </div>
      {msg && <div className="p-3 bg-indigo-950 border border-indigo-800 text-indigo-200 rounded-md text-sm">{msg}</div>}

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-200">Exception Queue ({exceptions.length})</h2>
        {exceptions.length === 0 ? <p className="text-xs text-slate-400">No exceptions.</p> : exceptions.map((ex) => (
          <div key={ex.id} className="p-3 bg-slate-950 border border-slate-800 rounded-lg flex justify-between items-center text-xs">
            <div>
              <div className="font-mono text-amber-300">{ex.business_name} • {ex.exception_type} ({ex.severity})</div>
              <div className="text-slate-400 mt-0.5">{ex.related_refs?.detail || JSON.stringify(ex.related_refs)}</div>
            </div>
            <div className="flex items-center gap-3">
              <StatusBadge status={ex.status} />
              {ex.status === 'open' && (
                <button type="button" onClick={() => handleResolve(ex.id)} className="text-indigo-400 hover:underline">Resolve</button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
        <h2 className="text-sm font-semibold text-slate-200">Recent Runs ({runs.length})</h2>
        {runs.map((r) => (
          <div key={r.id} className="p-2.5 bg-slate-950 border border-slate-800 rounded flex justify-between text-xs font-mono">
            <span className="text-slate-300">{formatUtcDate(r.started_at)}</span>
            <span className="text-slate-400">Matched: {r.matched_count} • Exceptions: {r.exception_count}</span>
            <StatusBadge status={r.status} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminRiskPage() {
  const [alerts, setAlerts] = useState([]);
  useEffect(() => {
    apiRequest('/admin/risk-alerts').then((r) => setAlerts(r.alerts || []));
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Platform Risk Monitoring</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
        {alerts.length === 0 ? <p className="text-xs text-slate-400">No risk alerts.</p> : alerts.map((a) => (
          <div key={a.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
            <div>
              <div className="font-mono text-amber-300">{a.business_name} • {a.rule_id} ({a.severity})</div>
              <div className="text-slate-400 mt-0.5">{a.explanation}</div>
            </div>
            <StatusBadge status={a.status} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminWebhooksPage() {
  const [deliveries, setDeliveries] = useState([]);
  useEffect(() => {
    apiRequest('/admin/webhook-deliveries').then((r) => setDeliveries(r.deliveries || []));
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Webhook Delivery Monitoring</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Platform Webhook Deliveries" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-950 border-b border-slate-800 text-xs font-semibold text-slate-400 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Merchant</th>
                <th scope="col" className="px-4 py-3">Event</th>
                <th scope="col" className="px-4 py-3">Attempts</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {deliveries.length === 0 ? <tr><td colSpan="5" className="px-4 py-6 text-center text-slate-400">No deliveries.</td></tr> : deliveries.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3 text-white">{d.business_name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-300">{d.event_type}</td>
                  <td className="px-4 py-3 text-xs text-slate-300">{d.attempt_count} {d.last_response_code ? `(HTTP ${d.last_response_code})` : ''}</td>
                  <td className="px-4 py-3"><StatusBadge status={d.status} /></td>
                  <td className="px-4 py-3 text-xs text-rose-300">{d.last_error || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState([]);
  useEffect(() => {
    apiRequest('/admin/audit-logs').then((r) => setLogs(r.audit_logs || []));
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Append-Only Audit Logs</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
        {logs.length === 0 ? <p className="text-xs text-slate-400">No audit entries.</p> : logs.map((a) => (
          <div key={a.id} className="p-3 bg-slate-950 border border-slate-800 rounded text-xs">
            <div className="flex justify-between font-mono text-slate-200">
              <span>{a.action}</span>
              <span className="text-slate-500">{formatUtcDate(a.created_at)}</span>
            </div>
            <div className="text-slate-400 mt-0.5">
              Actor: {a.actor_email || a.actor_type} • Target: {a.target_type} ({a.target_id}) {a.reason ? `• Reason: ${a.reason}` : ''}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
