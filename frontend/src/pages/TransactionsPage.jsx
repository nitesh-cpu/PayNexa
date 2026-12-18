import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatMoney, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function TransactionsPage() {
  const [txns, setTxns] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadTransactions() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (status) params.set('status', status);
      const data = await apiRequest(`/transactions?${params.toString()}`);
      setTxns(data.transactions || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTransactions();
  }, [status]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    loadTransactions();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Transactions</h1>
          <p className="text-sm text-slate-600 mt-0.5">Simulated captured payments with order & provider references</p>
        </div>
        <a
          href="/api/v1/transactions/export.csv"
          className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium px-3 py-2 rounded-md"
        >
          Export Simulated CSV
        </a>
      </div>

      <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order ref, txn ID, provider ref..."
          aria-label="Search transactions"
          className="flex-1 min-w-[220px] rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          aria-label="Filter by status"
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="">All Statuses</option>
          <option value="succeeded">Succeeded</option>
          <option value="partially_refunded">Partially Refunded</option>
          <option value="refunded">Refunded</option>
        </select>
        <button type="submit" className="bg-slate-900 text-white px-4 py-2 rounded-md text-sm font-medium">
          Search
        </button>
      </form>

      {error && <div role="alert" className="p-3 bg-rose-50 text-rose-800 rounded-md text-sm">{error}</div>}

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div tabIndex="0" role="region" aria-labelledby="txns-caption" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <caption id="txns-caption" className="sr-only">Simulated Payment Transactions</caption>
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Order Ref</th>
                <th scope="col" className="px-4 py-3">Amount</th>
                <th scope="col" className="px-4 py-3">Refunded</th>
                <th scope="col" className="px-4 py-3">Method</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Succeeded At</th>
                <th scope="col" className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr><td colSpan="7" className="px-4 py-6 text-center text-slate-500">Loading...</td></tr>
              ) : txns.length === 0 ? (
                <tr><td colSpan="7" className="px-4 py-6 text-center text-slate-500">No transactions found.</td></tr>
              ) : (
                txns.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs">{t.merchant_order_ref}</td>
                    <td className="px-4 py-3 font-mono font-medium">{formatMoney(t.amount_minor, t.currency)}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{formatMoney(t.refunded_minor, t.currency)}</td>
                    <td className="px-4 py-3 uppercase text-xs font-medium">{t.payment_method}</td>
                    <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-600">{formatUtcDate(t.succeeded_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link to={`/transactions/${t.id}`} className="text-blue-600 hover:underline font-medium text-xs">
                        Details →
                      </Link>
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
