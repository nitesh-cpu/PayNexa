import React, { useEffect, useState } from 'react';
import { apiRequest, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function WebhooksPage() {
  const [endpoints, setEndpoints] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [url, setUrl] = useState('https://webhook.site/paynexa-test');
  const [newSecret, setNewSecret] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');
  const [pendingToggle, setPendingToggle] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);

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

  useEffect(() => {
    if (!pendingToggle) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape' && !updatingId) {
        setPendingToggle(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingToggle, updatingId]);

  async function handleAddEndpoint(e) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setNewSecret('');
    try {
      const res = await apiRequest('/webhooks/endpoints', {
        method: 'POST',
        body: { url, subscribed_events: ['*'] },
      });
      setNewSecret(res.signing_secret);
      setSuccessMsg('Webhook endpoint registered.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleConfirmStatusChange() {
    if (!pendingToggle) return;
    const { endpoint, nextStatus } = pendingToggle;
    setError('');
    setSuccessMsg('');
    setUpdatingId(endpoint.id);
    try {
      const res = await apiRequest(`/webhooks/endpoints/${endpoint.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setEndpoints((prev) =>
        prev.map((ep) => (ep.id === endpoint.id ? res.endpoint : ep))
      );
      setDeliveries((prev) =>
        prev.map((d) =>
          d.endpoint_id === endpoint.id ? { ...d, endpoint_enabled: res.endpoint.enabled } : d
        )
      );
      setSuccessMsg(
        `Webhook endpoint ${res.endpoint.enabled ? 'activated' : 'deactivated'} successfully.`
      );
      setPendingToggle(null);
    } catch (err) {
      setError(err.message);
      setPendingToggle(null);
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleReplay(id) {
    setError('');
    setSuccessMsg('');
    try {
      await apiRequest(`/webhooks/deliveries/${id}/replay`, { method: 'POST' });
      setSuccessMsg('Webhook delivery scheduled for replay.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Webhook Center</h1>
        <p className="text-sm text-slate-600 mt-0.5">HMAC-SHA256 signed event deliveries with exponential backoff & manual replay</p>
      </div>

      {error && <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-md text-sm">{error}</div>}
      {successMsg && <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-md text-sm">{successMsg}</div>}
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
              <div key={ep.id} className="flex flex-wrap items-center justify-between gap-3 text-xs p-3 bg-slate-50 rounded border border-slate-200">
                <div className="min-w-0">
                  <div className="font-mono font-medium break-all">{ep.url}</div>
                  <div className="text-slate-500">Secret: {ep.secret_preview}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <StatusBadge status={ep.enabled ? 'enabled' : 'disabled'} />
                  {ep.enabled ? (
                    <button
                      type="button"
                      disabled={updatingId === ep.id}
                      onClick={() => setPendingToggle({ endpoint: ep, nextStatus: 'disabled' })}
                      className="px-2.5 py-1 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 disabled:opacity-50 font-medium"
                    >
                      Deactivate
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={updatingId === ep.id}
                      onClick={() => setPendingToggle({ endpoint: ep, nextStatus: 'enabled' })}
                      className="px-2.5 py-1 rounded border border-emerald-300 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 font-medium"
                    >
                      Activate
                    </button>
                  )}
                </div>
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
                deliveries.map((d) => {
                  const matchingEndpoint = endpoints.find((ep) => ep.id === d.endpoint_id);
                  const isEndpointDisabled =
                    d.endpoint_enabled === false ||
                    (matchingEndpoint ? !matchingEndpoint.enabled : false);
                  return (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-mono text-xs">{d.event_type}</td>
                      <td className="px-4 py-3 font-mono text-xs truncate max-w-[200px]">{d.endpoint_url}</td>
                      <td className="px-4 py-3 text-xs">{d.attempt_count} {d.last_response_code ? `(HTTP ${d.last_response_code})` : ''}</td>
                      <td className="px-4 py-3"><StatusBadge status={d.status} /></td>
                      <td className="px-4 py-3 text-xs text-slate-600">{formatUtcDate(d.updated_at)}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={isEndpointDisabled}
                          title={isEndpointDisabled ? 'Cannot replay delivery for a disabled endpoint' : 'Replay webhook delivery'}
                          onClick={() => handleReplay(d.id)}
                          className="text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline disabled:cursor-not-allowed text-xs font-medium"
                        >
                          Replay
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pendingToggle && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wh-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-lg max-w-md w-full p-6 space-y-4">
            <h3 id="wh-confirm-title" className="text-base font-semibold text-slate-900">
              {pendingToggle.nextStatus === 'disabled' ? 'Deactivate Webhook Endpoint?' : 'Activate Webhook Endpoint?'}
            </h3>
            <p className="text-sm text-slate-600">
              {pendingToggle.nextStatus === 'disabled'
                ? 'Disabled endpoints will stop receiving new webhook deliveries, retries, and manual replays. Historical delivery logs will be preserved.'
                : 'Activating this endpoint will allow it to receive new webhook deliveries and replays again.'}
            </p>
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-xs font-mono break-all text-slate-700">
              {pendingToggle.endpoint.url}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={Boolean(updatingId)}
                onClick={() => setPendingToggle(null)}
                className="px-3 py-1.5 rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(updatingId)}
                onClick={handleConfirmStatusChange}
                className={`px-3 py-1.5 rounded-md text-white text-xs font-medium disabled:opacity-50 ${
                  pendingToggle.nextStatus === 'disabled'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {updatingId
                  ? 'Updating...'
                  : pendingToggle.nextStatus === 'disabled'
                    ? 'Confirm Deactivate'
                    : 'Confirm Activate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
