import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatMoney, formatUtcDate } from '../../lib/api.js';
import { StatusBadge } from '../../components/StatusBadge.jsx';

export function AdminMerchantsPage() {
  const [merchants, setMerchants] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function loadMerchants() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/admin/merchants');
      setMerchants(res.merchants || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMerchants();
  }, []);

  async function handleStatusChange(merchant, nextStatus) {
    const reason = window.prompt(`Enter audit reason to set ${merchant.business_name} to "${nextStatus}":`, `Platform admin action: ${nextStatus}`);
    if (!reason || reason.trim().length < 3) return;
    setError('');
    setMsg('');
    try {
      await apiRequest(`/admin/merchants/${merchant.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus, reason: reason.trim() },
      });
      setMsg(`Updated ${merchant.business_name} status to ${nextStatus}.`);
      await loadMerchants();
    } catch (err) {
      setError(err.message);
    }
  }

  const filtered = merchants.filter((m) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      m.business_name.toLowerCase().includes(q) ||
      m.id.toLowerCase().includes(q) ||
      (m.owner_email || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">All Merchants</h1>
          <p className="text-sm text-slate-400 mt-0.5">Select a merchant to inspect scoped operations or update account status</p>
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, ID, or owner email..."
          aria-label="Search merchants"
          className="w-72 rounded-md border border-slate-700 bg-slate-900 text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {error && <div role="alert" className="p-3 bg-rose-950 border border-rose-800 text-rose-200 rounded-md text-sm">{error}</div>}
      {msg && <div className="p-3 bg-indigo-950 border border-indigo-800 text-indigo-200 rounded-md text-sm">{msg}</div>}

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Merchants Table" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-950 border-b border-slate-800 text-xs font-semibold text-slate-400 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Merchant Name</th>
                <th scope="col" className="px-4 py-3">Merchant ID</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Registered</th>
                <th scope="col" className="px-4 py-3">Payment Activity</th>
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {loading ? (
                <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-400">Loading merchants...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-400">No merchants found.</td></tr>
              ) : (
                filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">{m.business_name}</div>
                      <div className="text-xs text-slate-400">{m.owner_email}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">{m.id.slice(0, 8)}...</td>
                    <td className="px-4 py-3"><StatusBadge status={m.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-400">{formatUtcDate(m.created_at)}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-200">
                      {formatMoney(m.txn_volume_minor, m.default_currency)} ({m.txn_count} txns)
                    </td>
                    <td className="px-4 py-3 text-right space-x-3 text-xs">
                      <Link to={`/admin/merchants/${m.id}`} className="text-indigo-400 hover:underline font-medium">
                        Inspect →
                      </Link>
                      {m.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(m, 'suspended')}
                          className="text-rose-400 hover:underline"
                        >
                          Suspend
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(m, 'active')}
                          className="text-emerald-400 hover:underline"
                        >
                          Activate
                        </button>
                      )}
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
