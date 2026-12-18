import React, { useEffect, useState } from 'react';
import { apiRequest, formatUtcDate } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function DeveloperPage() {
  const [keys, setKeys] = useState([]);
  const [team, setTeam] = useState([]);
  const [keyName, setKeyName] = useState('Backend Integration Key');
  const [newKeySecret, setNewKeySecret] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('developer');
  const [inviteResult, setInviteResult] = useState('');
  const [error, setError] = useState('');

  async function loadAll() {
    const [kRes, tRes] = await Promise.all([
      apiRequest('/merchants/api-keys'),
      apiRequest('/merchants/team'),
    ]);
    setKeys(kRes.api_keys || []);
    setTeam(tRes.members || []);
  }

  useEffect(() => {
    loadAll().catch((e) => setError(e.message));
  }, []);

  async function handleCreateKey(e) {
    e.preventDefault();
    setError('');
    setNewKeySecret('');
    try {
      const res = await apiRequest('/merchants/api-keys', { method: 'POST', body: { name: keyName } });
      setNewKeySecret(res.secret_key);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRevokeKey(id) {
    if (!window.confirm('Revoke this API key immediately?')) return;
    await apiRequest(`/merchants/api-keys/${id}/revoke`, { method: 'POST' });
    await loadAll();
  }

  async function handleInvite(e) {
    e.preventDefault();
    setError('');
    setInviteResult('');
    try {
      const res = await apiRequest('/merchants/team/invite', {
        method: 'POST',
        body: { email: inviteEmail, role: inviteRole },
      });
      setInviteEmail('');
      setInviteResult(
        res.member.simulated_temp_password
          ? `Invited ${res.member.email} (${res.member.role}). Simulated temp password: ${res.member.simulated_temp_password}`
          : `Added ${res.member.email} as ${res.member.role}.`
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Developer Settings & Team RBAC</h1>
        <p className="text-sm text-slate-600 mt-0.5">Manage test-mode API keys and merchant team access</p>
      </div>

      {error && <div role="alert" className="p-3 bg-rose-50 text-rose-800 rounded-md text-sm">{error}</div>}

      {/* API Keys */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Test API Keys</h2>
        {newKeySecret && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-1">
            <div className="font-semibold text-emerald-900">New Secret Key (shown once only):</div>
            <code className="block font-mono bg-white p-2 rounded border border-emerald-200">{newKeySecret}</code>
          </div>
        )}
        <form onSubmit={handleCreateKey} className="flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[220px]">
            <label htmlFor="keyName" className="block text-xs font-semibold text-slate-700 mb-1">Key Label</label>
            <input
              id="keyName"
              type="text"
              required
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-md">
            Generate Test Key
          </button>
        </form>

        <div className="space-y-2">
          {keys.map((k) => (
            <div key={k.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
              <div>
                <div className="font-semibold">{k.name}</div>
                <div className="font-mono text-slate-500">{k.key_prefix}•••••••• • Created {formatUtcDate(k.created_at)}</div>
              </div>
              <div className="flex items-center gap-3">
                <StatusBadge status={k.status} />
                {k.status === 'active' && (
                  <button type="button" onClick={() => handleRevokeKey(k.id)} className="text-rose-700 hover:underline font-medium">
                    Revoke
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Team Members */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Team Members & Roles</h2>
        {inviteResult && <div className="p-3 bg-blue-50 text-blue-900 rounded-md text-xs font-mono">{inviteResult}</div>}
        <form onSubmit={handleInvite} className="flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[220px]">
            <label htmlFor="invEmail" className="block text-xs font-semibold text-slate-700 mb-1">Team Member Email</label>
            <input
              id="invEmail"
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="dev@merchant.test"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="invRole" className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
            <select
              id="invRole"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="developer">Developer</option>
              <option value="finance_ops">Finance / Ops</option>
              <option value="owner">Owner</option>
            </select>
          </div>
          <button type="submit" className="bg-slate-900 text-white text-sm font-medium px-4 py-2 rounded-md">
            Invite Member
          </button>
        </form>

        <div className="space-y-2">
          {team.map((m) => (
            <div key={m.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
              <div>
                <div className="font-semibold">{m.name} ({m.email})</div>
                <div className="text-slate-500 uppercase font-mono">{m.role}</div>
              </div>
              <StatusBadge status={m.status} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
