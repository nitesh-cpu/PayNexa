import React, { useEffect, useState } from 'react';
import { apiRequest, formatMoney, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function LedgerPage() {
  const [accounts, setAccounts] = useState([]);
  const [journals, setJournals] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([apiRequest('/ledger/accounts'), apiRequest('/ledger/journals')])
      .then(([accRes, jRes]) => {
        setAccounts(accRes.accounts || []);
        setJournals(jRes.journals || []);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-slate-500">Loading double-entry ledger...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Double-Entry Ledger Explorer</h1>
        <p className="text-sm text-slate-600 mt-0.5">Immutable, balanced posted journals (Total Debits = Total Credits)</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {accounts.map((a) => (
          <div key={a.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-[11px] font-mono text-slate-500 uppercase">{a.account_code} ({a.account_type})</div>
            <div className="text-xs font-medium text-slate-800 mt-0.5">{a.account_name}</div>
            <div className="mt-3 text-xs font-mono space-y-0.5">
              <div>DR: {formatMoney(a.total_debit_minor, a.currency)}</div>
              <div>CR: {formatMoney(a.total_credit_minor, a.currency)}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Ledger Journals" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Posted At</th>
                <th scope="col" className="px-4 py-3">Journal Type</th>
                <th scope="col" className="px-4 py-3">Source</th>
                <th scope="col" className="px-4 py-3">Entries (DR / CR)</th>
                <th scope="col" className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {journals.length === 0 ? (
                <tr><td colSpan="5" className="px-4 py-6 text-center text-slate-500">No posted journals yet.</td></tr>
              ) : (
                journals.map((j) => (
                  <tr key={j.id}>
                    <td className="px-4 py-3 text-xs text-slate-600">{formatUtcDate(j.posted_at)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{j.journal_type}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{j.source_type}: {j.source_id.slice(0, 8)}</td>
                    <td className="px-4 py-3 font-mono text-xs space-y-0.5">
                      {j.entries.map((e) => (
                        <div key={e.entry_id}>
                          {e.debit_minor > 0 ? 'DR' : 'CR'} {e.account_code}: {formatMoney(e.debit_minor || e.credit_minor, e.currency)}
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={j.status} /></td>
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
