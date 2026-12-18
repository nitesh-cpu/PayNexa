import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiRequest, formatMoney } from '../lib/api.js';
import { SimulatedBanner } from '../components/SimulatedBanner.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';

const METHODS = [
  { id: 'upi', label: 'Simulated UPI' },
  { id: 'card', label: 'Simulated Card (Tokenized)' },
  { id: 'netbanking', label: 'Simulated Net Banking' },
  { id: 'wallet', label: 'Simulated Wallet' },
];

const SCENARIOS = [
  { id: 'success', label: 'Success (Instant Capture + Ledger)' },
  { id: 'decline', label: 'Decline (Bank/Issuer Rejected)' },
  { id: 'pending', label: 'Pending (Resolved by Smart Recovery)' },
  { id: 'timeout', label: 'Timeout (Unknown -> Status Inquiry)' },
  { id: 'provider_downtime', label: 'Provider Unavailable' },
];

export function CheckoutPage() {
  const { token } = useParams();
  const [checkout, setCheckout] = useState(null);
  const [method, setMethod] = useState('upi');
  const [scenario, setScenario] = useState('success');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest(`/checkout/${token}`)
      .then((data) => setCheckout(data.checkout))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

  async function handlePay(e) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/v1/checkout/${token}/pay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `pay_${token}_${Date.now()}`,
        },
        body: JSON.stringify({ payment_method: method, scenario }),
      });
      const data = await res.json();
      if (!res.ok && !data.attempt) {
        throw new Error(data?.error?.message || 'Payment failed');
      }
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <SimulatedBanner />
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-sm p-6 space-y-6">
          {loading ? (
            <div className="text-sm text-slate-500">Loading hosted checkout...</div>
          ) : error && !checkout ? (
            <div role="alert" className="p-4 bg-rose-50 text-rose-800 rounded-lg text-sm">{error}</div>
          ) : (
            <>
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <div className="text-xs font-semibold text-blue-700 uppercase tracking-wider">Hosted Checkout • Test Mode</div>
                  <h1 className="text-xl font-bold text-slate-900 mt-1">{checkout.business_name}</h1>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">Ref: {checkout.merchant_order_ref}</div>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-bold font-mono text-slate-900">
                    {formatMoney(checkout.amount_minor, checkout.currency)}
                  </div>
                  <StatusBadge status={result?.order_status || checkout.order_status} />
                </div>
              </div>

              {error && <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-md text-sm">{error}</div>}

              {result ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Attempt Outcome</span>
                      <StatusBadge status={result.attempt?.status} />
                    </div>
                    {result.attempt?.provider_reference && (
                      <div className="text-xs font-mono text-slate-600">
                        Provider Ref: {result.attempt.provider_reference}
                      </div>
                    )}
                    {result.attempt?.failure_reason && (
                      <div className="text-xs text-rose-700">{result.attempt.failure_reason}</div>
                    )}
                    {result.payment_transaction && (
                      <div className="text-xs text-emerald-700 font-medium">
                        Transaction ID: {result.payment_transaction.id} (Balanced Ledger Posted)
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <Link to="/transactions" className="text-sm font-medium text-blue-600 hover:underline">
                      View in Merchant Dashboard →
                    </Link>
                    {result.attempt?.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => setResult(null)}
                        className="text-sm font-medium text-slate-700 hover:underline"
                      >
                        Try Another Simulated Attempt
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handlePay} className="space-y-4">
                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-2">Simulated Payment Method</span>
                    <div className="grid grid-cols-2 gap-2">
                      {METHODS.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setMethod(m.id)}
                          className={`px-3 py-2 rounded-md border text-xs font-medium text-left transition-colors ${
                            method === m.id
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="sim-scenario" className="block text-xs font-semibold text-slate-700 mb-1">
                      Deterministic Simulator Outcome
                    </label>
                    <select
                      id="sim-scenario"
                      value={scenario}
                      onChange={(e) => setScenario(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {SCENARIOS.map((s) => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                    </select>
                  </div>

                  <p className="text-[11px] text-slate-500">
                    No raw PAN, CVV, or UPI PIN is collected. Simulated payment tokens only.
                  </p>

                  <button
                    type="submit"
                    disabled={submitting || checkout.session_status !== 'open'}
                    className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold py-2.5 px-4 rounded-md text-sm"
                  >
                    {submitting ? 'Processing Simulated Payment...' : `Pay ${formatMoney(checkout.amount_minor, checkout.currency)} (Simulated)`}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
