import React, { useEffect, useState } from 'react';
import { apiRequest, formatUtcDate } from '../../lib/api.js';
import { StatusBadge } from '../../components/StatusBadge.jsx';

function useDevDiagnostics() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/dev/diagnostics')
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  return { data, loading, error };
}

export function DevHealthPage() {
  const { data, loading, error } = useDevDiagnostics();
  if (loading) return <div className="text-sm text-slate-400">Loading technical diagnostics...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-950 border border-rose-800 text-rose-200 rounded-lg text-sm">{error}</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">API & Worker Health</h1>
        <p className="text-sm text-slate-400 mt-0.5">Read-only technical diagnostics for Platform Developer</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <div className="text-slate-400 uppercase">Express API</div>
          <div className="text-xl font-bold font-mono text-emerald-400 mt-2">{data.services.api}</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <div className="text-slate-400 uppercase">PostgreSQL</div>
          <div className="text-xl font-bold font-mono text-emerald-400 mt-2">
            {data.services.database.status} ({data.services.database.latency_ms} ms)
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <div className="text-slate-400 uppercase">Redis / BullMQ</div>
          <div className="text-xl font-bold font-mono text-white mt-2">{data.services.redis.status}</div>
        </div>
      </div>

      <div className="bg-slate-900 border border-amber-800/60 rounded-xl p-5 text-xs text-amber-200 space-y-1">
        <div className="font-semibold uppercase tracking-wider">Reported Diagnostic Limitations</div>
        {(data.missing_capabilities || []).map((item) => (
          <div key={item}>• {item}</div>
        ))}
      </div>
    </div>
  );
}

export function DevQueuesPage() {
  const { data, loading, error } = useDevDiagnostics();
  if (loading) return <div className="text-sm text-slate-400">Loading queue status...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-950 border border-rose-800 text-rose-200 rounded-lg text-sm">{error}</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Queue & Background Job Monitoring</h1>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-slate-200">Transactional Outbox</h2>
          {data.queues.outbox.map((row) => (
            <div key={row.status} className="flex justify-between p-2 bg-slate-950 rounded">
              <span className="font-mono text-slate-300">{row.status}</span>
              <span className="font-mono font-bold text-white">{row.count}</span>
            </div>
          ))}
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-slate-200">Webhook Deliveries</h2>
          {data.queues.webhooks.map((row) => (
            <div key={row.status} className="flex justify-between p-2 bg-slate-950 rounded">
              <span className="font-mono text-slate-300">{row.status}</span>
              <span className="font-mono font-bold text-white">{row.count}</span>
            </div>
          ))}
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-slate-200">Payment Recovery Queue</h2>
          <div className="text-2xl font-bold font-mono text-amber-300">{data.queues.pending_recovery}</div>
          <div className="text-slate-400">Attempts in pending/unknown state</div>
        </div>
      </div>
    </div>
  );
}

export function DevErrorsPage() {
  const { data, loading, error } = useDevDiagnostics();
  if (loading) return <div className="text-sm text-slate-400">Loading error diagnostics...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-950 border border-rose-800 text-rose-200 rounded-lg text-sm">{error}</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Payment Error Diagnostics</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
        {data.recent_payment_errors.length === 0 ? (
          <p className="text-xs text-slate-400">No recent failed/unknown payment attempts.</p>
        ) : (
          data.recent_payment_errors.map((err) => (
            <div key={err.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="font-mono text-rose-300">{err.failure_code || err.status} • {err.payment_method.toUpperCase()}</div>
                <div className="text-slate-400">req: {err.request_id} • {err.failure_reason}</div>
              </div>
              <span className="text-slate-500 font-mono">{formatUtcDate(err.updated_at)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function DevSimulatorPage() {
  const { data, loading, error } = useDevDiagnostics();
  if (loading) return <div className="text-sm text-slate-400">Loading simulator status...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-950 border border-rose-800 text-rose-200 rounded-lg text-sm">{error}</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Provider Simulator Status (Read-Only)</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2 max-w-lg text-xs">
        <div className="flex justify-between"><span className="text-slate-400">Default Scenario</span><span className="font-mono text-white">{data.simulator.default_scenario}</span></div>
        <div className="flex justify-between"><span className="text-slate-400">Simulated Latency</span><span className="font-mono text-white">{data.simulator.latency_ms} ms</span></div>
        <div className="flex justify-between"><span className="text-slate-400">Last Updated</span><span className="font-mono text-slate-300">{formatUtcDate(data.simulator.updated_at)}</span></div>
      </div>
    </div>
  );
}

export function DevWebhooksPage() {
  const { data, loading, error } = useDevDiagnostics();
  if (loading) return <div className="text-sm text-slate-400">Loading webhook diagnostics...</div>;
  if (error) return <div role="alert" className="p-4 bg-rose-950 border border-rose-800 text-rose-200 rounded-lg text-sm">{error}</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Webhook Delivery Diagnostics</h1>
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
        {data.recent_webhook_failures.length === 0 ? (
          <p className="text-xs text-slate-400">No retrying or dead-letter webhook deliveries.</p>
        ) : (
          data.recent_webhook_failures.map((w) => (
            <div key={w.id} className="p-3 bg-slate-950 border border-slate-800 rounded flex justify-between items-center text-xs">
              <div>
                <div className="font-mono text-white">{w.event_type} • Attempts: {w.attempt_count}</div>
                <div className="text-rose-300">{w.last_error || `HTTP ${w.last_response_code}`}</div>
              </div>
              <StatusBadge status={w.status} />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
