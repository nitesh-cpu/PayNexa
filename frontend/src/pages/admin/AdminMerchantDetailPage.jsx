import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiRequest, formatMoney, formatUtcDate } from '../../lib/api.js';
import { StatusBadge } from '../../components/StatusBadge.jsx';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'refunds', label: 'Refunds' },
  { id: 'settlements', label: 'Settlements' },
  { id: 'api_keys', label: 'API Keys' },
  { id: 'webhooks', label: 'Webhooks' },
  { id: 'members', label: 'Users & Roles' },
  { id: 'risk', label: 'Risk Activity' },
];

export function AdminMerchantDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiRequest(`/admin/merchants/${id}/details`)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="text-sm text-slate-400">Loading merchant inspection view...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-950 border border-rose-800 text-rose-200 rounded-lg text-sm">{error}</div>;
  if (!data) return null;

  const { merchant, summary, transactions, refunds, settlements, api_keys: apiKeys, webhooks, members, risk_alerts: riskAlerts } = data;

  return (
    <div className="space-y-6">
      <div role="status" className="px-4 py-2.5 rounded-lg bg-indigo-950 border border-indigo-700 text-indigo-200 text-xs font-medium flex items-center justify-between">
        <span>Viewing <strong>{merchant.business_name}</strong> as Platform Admin (Read-Only Scoped Inspection)</span>
        <Link to="/admin/merchants" className="text-indigo-300 hover:underline">← Back to All Merchants</Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">{merchant.business_name}</h1>
          <p className="text-xs font-mono text-slate-400 mt-0.5">ID: {merchant.id} • Owner: {merchant.owner_email}</p>
        </div>
        <StatusBadge status={merchant.status} />
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-3">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeTab === tab.id ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
            <div className="text-xs text-slate-400 uppercase">Captured Volume</div>
            <div className="text-2xl font-bold font-mono text-white mt-2">{formatMoney(summary.volume_minor, merchant.default_currency)}</div>
            <div className="text-xs text-slate-400 mt-1">{summary.txn_count} transactions</div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
            <div className="text-xs text-slate-400 uppercase">Total Refunded</div>
            <div className="text-2xl font-bold font-mono text-white mt-2">{formatMoney(summary.refunded_minor, merchant.default_currency)}</div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
            <div className="text-xs text-slate-400 uppercase">Settlement Config</div>
            <div className="text-2xl font-bold font-mono text-white mt-2">{merchant.settlement_cycle}</div>
            <div className="text-xs text-slate-400 mt-1">Fee: {merchant.fee_bps} bps • {merchant.default_currency}</div>
          </div>
        </div>
      )}

      {activeTab === 'transactions' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          {transactions.length === 0 ? <p className="text-xs text-slate-400">No transactions.</p> : transactions.map((t) => (
            <div key={t.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="font-mono text-white">{t.merchant_order_ref} • {formatMoney(t.amount_minor, t.currency)}</div>
                <div className="text-slate-400">{t.payment_method} • {t.provider_reference}</div>
              </div>
              <StatusBadge status={t.status} />
            </div>
          ))}
        </div>
      )}

      {activeTab === 'refunds' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          {refunds.length === 0 ? <p className="text-xs text-slate-400">No refunds.</p> : refunds.map((r) => (
            <div key={r.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="font-mono text-white">{formatMoney(r.amount_minor, r.currency)}</div>
                <div className="text-slate-400">{r.reason}</div>
              </div>
              <StatusBadge status={r.status} />
            </div>
          ))}
        </div>
      )}

      {activeTab === 'settlements' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          {settlements.length === 0 ? <p className="text-xs text-slate-400">No settlement batches.</p> : settlements.map((s) => (
            <div key={s.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="font-mono text-white">Net: {formatMoney(s.net_minor, s.currency)} (Gross: {formatMoney(s.gross_minor, s.currency)})</div>
                <div className="text-slate-400">{s.settlement_cycle} • {formatUtcDate(s.created_at)}</div>
              </div>
              <StatusBadge status={s.status} />
            </div>
          ))}
        </div>
      )}

      {activeTab === 'api_keys' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          {apiKeys.length === 0 ? <p className="text-xs text-slate-400">No API keys.</p> : apiKeys.map((k) => (
            <div key={k.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="text-white font-medium">{k.name}</div>
                <div className="font-mono text-slate-400">{k.key_prefix}••••••••</div>
              </div>
              <StatusBadge status={k.status} />
            </div>
          ))}
        </div>
      )}

      {activeTab === 'webhooks' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          {webhooks.length === 0 ? <p className="text-xs text-slate-400">No webhook endpoints.</p> : webhooks.map((w) => (
            <div key={w.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="font-mono text-white">{w.url}</div>
                <div className="text-slate-400">Secret: {w.secret_preview}</div>
              </div>
              <StatusBadge status={w.enabled ? 'enabled' : 'disabled'} />
            </div>
          ))}
        </div>
      )}

      {activeTab === 'members' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          {members.length === 0 ? <p className="text-xs text-slate-400">No members.</p> : members.map((m) => (
            <div key={m.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="text-white font-medium">{m.name} ({m.email})</div>
                <div className="font-mono text-slate-400 uppercase">{m.role}</div>
              </div>
              <StatusBadge status={m.status} />
            </div>
          ))}
        </div>
      )}

      {activeTab === 'risk' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          {riskAlerts.length === 0 ? <p className="text-xs text-slate-400">No risk alerts.</p> : riskAlerts.map((a) => (
            <div key={a.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="font-mono text-amber-300">{a.rule_id} ({a.severity})</div>
                <div className="text-slate-400">{a.explanation}</div>
              </div>
              <StatusBadge status={a.status} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
