import React, { useEffect, useState } from 'react';
import { apiRequest, formatMoney, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function SettlementsPage() {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState('');

  async function loadBatches() {
    setLoading(true);
    try {
      const res = await apiRequest('/settlements');
      setBatches(res.settlements || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBatches();
  }, []);

  async function handleRunSettlement() {
    setRunning(true);
    setMsg('');
    try {
      const res = await apiRequest('/settlements/run', { method: 'POST', body: { scenario: 'paid_simulated' } });
      setMsg(res.created ? `Created simulated T+1 batch ${res.batch.id}` : res.reason);
      await loadBatches();
    } catch (err) {
      setMsg(err.message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Settlements (T+1 Simulated)</h1>
          <p className="text-sm text-slate-600 mt-0.5">Reproducible batch calculation (0% fee model: Gross - Refunds = Net)</p>
        </div>
        <button
          type="button"
          onClick={handleRunSettlement}
          disabled={running}
          className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-md"
        >
          {running ? 'Calculating...' : 'Run Simulated Settlement Batch'}
        </button>
      </div>

      {msg && <div className="p-3 bg-blue-50 border border-blue-200 text-blue-900 rounded-md text-sm">{msg}</div>}

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Settlement Batches" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Batch ID</th>
                <th scope="col" className="px-4 py-3">Cycle</th>
                <th scope="col" className="px-4 py-3">Gross</th>
                <th scope="col" className="px-4 py-3">Refunds</th>
                <th scope="col" className="px-4 py-3">Fees</th>
                <th scope="col" className="px-4 py-3">Net Payable</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr><td colSpan="8" className="px-4 py-6 text-center text-slate-500">Loading...</td></tr>
              ) : batches.length === 0 ? (
                <tr><td colSpan="8" className="px-4 py-6 text-center text-slate-500">No settlement batches yet.</td></tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-mono text-xs">{b.id.slice(0, 8)}...</td>
                    <td className="px-4 py-3 text-xs">{b.settlement_cycle} ({b.rule_version})</td>
                    <td className="px-4 py-3 font-mono">{formatMoney(b.gross_minor, b.currency)}</td>
                    <td className="px-4 py-3 font-mono text-rose-700">{formatMoney(b.refunds_minor, b.currency)}</td>
                    <td className="px-4 py-3 font-mono text-slate-500">{formatMoney(b.fees_minor, b.currency)}</td>
                    <td className="px-4 py-3 font-mono font-semibold">{formatMoney(b.net_minor, b.currency)}</td>
                    <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-600">{formatUtcDate(b.created_at)}</td>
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
