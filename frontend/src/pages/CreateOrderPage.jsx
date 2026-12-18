import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatMoney } from '../lib/api.js';

export function CreateOrderPage() {
  const [amountInr, setAmountInr] = useState('499.00');
  const [merchantRef, setMerchantRef] = useState(`ORD-${Date.now().toString().slice(-6)}`);
  const [createdSession, setCreatedSession] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleCreate(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const amountMinor = Math.round(parseFloat(amountInr) * 100);
      if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
        throw new Error('Enter a valid positive INR amount.');
      }

      const orderRes = await apiRequest('/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': `ord_${merchantRef}` },
        body: {
          amount_minor: amountMinor,
          currency: 'INR',
          merchant_order_ref: merchantRef,
        },
      });

      const sessRes = await apiRequest('/checkout-sessions', {
        method: 'POST',
        body: { order_id: orderRes.order.id },
      });

      setCreatedSession({
        order: orderRes.order,
        session: sessRes.checkout_session,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Create Order & Hosted Checkout</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Generates an order in integer minor units (paise) and opens a simulated checkout session.
        </p>
      </div>

      {error && <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-md text-sm">{error}</div>}

      <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
        <div>
          <label htmlFor="amountInr" className="block text-xs font-semibold text-slate-700 mb-1">Amount (INR)</label>
          <input
            id="amountInr"
            type="number"
            step="0.01"
            min="1"
            required
            value={amountInr}
            onChange={(e) => setAmountInr(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div>
          <label htmlFor="merchantRef" className="block text-xs font-semibold text-slate-700 mb-1">Merchant Order Reference</label>
          <input
            id="merchantRef"
            type="text"
            required
            value={merchantRef}
            onChange={(e) => setMerchantRef(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium px-4 py-2 rounded-md text-sm"
        >
          {loading ? 'Creating...' : 'Create Order & Checkout Link'}
        </button>
      </form>

      {createdSession && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-emerald-900">Checkout Session Ready (Simulated)</div>
          <div className="text-xs text-emerald-800 space-y-1 font-mono">
            <div>Order ID: {createdSession.order.id}</div>
            <div>Amount: {formatMoney(createdSession.order.amount_minor, createdSession.order.currency)}</div>
          </div>
          <Link
            to={`/checkout/${createdSession.session.checkout_token}`}
            className="inline-block bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium px-4 py-2 rounded-md"
          >
            Open Hosted Checkout →
          </Link>
        </div>
      )}
    </div>
  );
}
