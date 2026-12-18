import React, { useEffect, useState } from 'react';
import { apiRequest, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function WebhooksPage() {
  const [endpoints, setEndpoints] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [url, setUrl] = useState('https://webhook.site/paynexa-test');
  const [newSecret, setNewSecret] = useState('');
  const [error, setError] = useState('');

  async function loadAll() {
    const [epRes, delRes] = await Promise.all([
      apiRequest('/webhooks/endpoints'),
      apiRequest('/webhooks/deliveries'),
    ]);
    setEndpoints(epRes.endpoints || []);
    setDeliveries(delRes.deliveries || []);
  }

  useEffect(() => {
    loadAll().catch((e) => setError(e.message));
  }, []);

  async function handleAddEndpoint(e) {
    e.preventDefault();
    setError('');
    setNewSecret('');
    try {
      const res = await apiRequest('/webhooks/endpoints', {
        method: 'POST',
        body: { url, subscribed_events: ['*'] },
      });
      setNewSecret(res.signing_secret);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleReplay(id) {
    await apiRequest(`/webhooks/deliveries/${id}/replay`, { method: 'POST' });
    await loadAll();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Webhook Center</h1>
        <p className="text-sm text-slate-600 mt-0.5">HMAC-SHA256 signed event deliveries with exponential backoff & manual replay</p>
      </div>

      {error && <div role="alert" className="p-3 bg-rose-50 text-rose-800 rounded-md text-sm">{error}</div>}
      {newSecret && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-1">
          <div className="font-semibold text-emerald-900">Endpoint Registered — Copy Signing Secret Now:</div>
          <code className="block font-mono bg-white p-2 rounded border border-emerald-200 text-emerald-900">{newSecret}</code>
        </div>
      )}

      <form onSubmit={handleAddEndpoint} className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[260px]">
          <label htmlFor="whUrl" className="block text-xs font-semibold text-slate-700 mb-1">HTTPS Webhook Endpoint URL</label>
          <input
            id="whUrl"
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
          />
        </div>
        <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-md">
          Register Endpoint
        </button>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Registered Endpoints</h2>
        {endpoints.length === 0 ? (
          <p className="text-xs text-slate-500">No webhook endpoints registered.</p>
        ) : (
          <div className="space-y-2">
            {endpoints.map((ep) => (
              <div key={ep.id} className="flex items-center justify-between text-xs p-3 bg-slate-50 rounded border border-slate-200">
                <div>
                  <div className="font-mono font-medium">{ep.url}</div>
                  <div className="text-slate-500">Secret: {ep.secret_preview}</div>
                </div>
                <StatusBadge status={ep.enabled ? 'active' : 'suspended'} />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div tabIndex="0" role="region" aria-label="Webhook Deliveries" className="table-wrapper">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">Event Type</th>
                <th scope="col" className="px-4 py-3">Endpoint</th>
                <th scope="col" className="px-4 py-3">Attempts</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Last Attempt</th>
                <th scope="col" className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {deliveries.length === 0 ? (
                <tr><td colSpan="6" className="px-4 py-6 text-center text-slate-500">No webhook deliveries yet.</td></tr>
              ) : (
                deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-mono text-xs">{d.event_type}</td>
                    <td className="px-4 py-3 font-mono text-xs truncate max-w-[200px]">{d.endpoint_url}</td>
                    <td className="px-4 py-3 text-xs">{d.attempt_count} {d.last_response_code ? `(HTTP ${d.last_response_code})` : ''}</td>
                    <td className="px-4 py-3"><StatusBadge status={d.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-600">{formatUtcDate(d.updated_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleReplay(d.id)}
                        className="text-blue-600 hover:underline text-xs font-medium"
                      >
                        Replay
                      </button>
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
