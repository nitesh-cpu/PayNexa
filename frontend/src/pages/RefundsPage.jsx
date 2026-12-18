import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatMoney, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function RefundsPage() {
  const [refunds, setRefunds] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/refunds')
      .then((d) => setRefunds(d.refunds || []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Refunds</h1>
        <p className="text-sm text-slate-600 mt-0.5">Independent refund lifecycle with compensating ledger entries</p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Refunds Table" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Order Ref</th>
                <th scope="col" className="px-4 py-3">Amount</th>
                <th scope="col" className="px-4 py-3">Reason</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Created</th>
                <th scope="col" className="px-4 py-3 text-right">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-500">Loading...</td></tr>
              ) : refunds.length === 0 ? (
                <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-500">No refunds issued yet.</td></tr>
              ) : (
                refunds.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono text-xs">{r.merchant_order_ref}</td>
                    <td className="px-4 py-3 font-mono font-medium">{formatMoney(r.amount_minor, r.currency)}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{r.reason}</td>
                    <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-600">{formatUtcDate(r.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link to={`/transactions/${r.payment_transaction_id}`} className="text-blue-600 hover:underline text-xs font-medium">
                        View Txn →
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
