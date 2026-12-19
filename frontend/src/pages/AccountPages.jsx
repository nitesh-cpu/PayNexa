import React, { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function TeamPage() {
  const [team, setTeam] = useState([]);
  const [role, setRole] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('developer');
  const [inviteResult, setInviteResult] = useState('');
  const [error, setError] = useState('');

  async function load() {
    const [tRes, mRes] = await Promise.all([
      apiRequest('/merchants/team'),
      apiRequest('/merchants/current'),
    ]);
    setTeam(tRes.members || []);
    setRole(mRes.role || '');
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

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
          : `Updated ${res.member.email} as ${res.member.role}.`
      );
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Team & Permissions</h1>
        <p className="text-sm text-slate-600 mt-0.5">Merchant-scoped RBAC members (Owner, Developer, Finance Manager, Support Agent)</p>
      </div>
      {error && <div role="alert" className="p-3 bg-rose-50 text-rose-800 rounded-md text-sm">{error}</div>}
      {inviteResult && <div className="p-3 bg-blue-50 text-blue-900 rounded-md text-xs font-mono">{inviteResult}</div>}

      {role === 'owner' && (
        <form onSubmit={handleInvite} className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[220px]">
            <label htmlFor="invEmail" className="block text-xs font-semibold text-slate-700 mb-1">Team Member Email</label>
            <input
              id="invEmail"
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="member@merchant.test"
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
              <option value="developer">Merchant Developer</option>
              <option value="finance_ops">Finance Manager</option>
              <option value="support">Support Agent</option>
              <option value="owner">Merchant Owner</option>
            </select>
          </div>
          <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-md">
            Invite Member
          </button>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-2">
        {team.map((m) => (
          <div key={m.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
            <div>
              <div className="font-semibold text-slate-900">{m.name} ({m.email})</div>
              <div className="text-slate-500 uppercase font-mono">{m.role}</div>
            </div>
            <StatusBadge status={m.status} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function BusinessSettingsPage() {
  const [merchant, setMerchant] = useState(null);
  const [businessName, setBusinessName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [cycle, setCycle] = useState('T+1');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/merchants/current')
      .then((res) => {
        setMerchant(res.merchant);
        setBusinessName(res.merchant.business_name);
        setContactEmail(res.merchant.contact_email);
        setCycle(res.merchant.settlement_cycle);
      })
      .catch((e) => setError(e.message));
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      const res = await apiRequest('/merchants/current', {
        method: 'PATCH',
        body: { business_name: businessName, contact_email: contactEmail, settlement_cycle: cycle },
      });
      setMerchant(res.merchant);
      setMsg('Business settings updated.');
    } catch (err) {
      setError(err.message);
    }
  }

  if (!merchant && !error) return <div className="text-sm text-slate-500">Loading settings...</div>;

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Business Settings</h1>
        <p className="text-sm text-slate-600 mt-0.5">Merchant profile and settlement cadence configuration</p>
      </div>
      {error && <div role="alert" className="p-3 bg-rose-50 text-rose-800 rounded-md text-sm">{error}</div>}
      {msg && <div role="status" className="p-3 bg-emerald-50 text-emerald-800 rounded-md text-sm">{msg}</div>}

      {merchant && (
        <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
          <div>
            <label htmlFor="bizName" className="block text-xs font-semibold text-slate-700 mb-1">Business Name</label>
            <input id="bizName" type="text" required value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="bizEmail" className="block text-xs font-semibold text-slate-700 mb-1">Contact Email</label>
            <input id="bizEmail" type="email" required value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="bizCycle" className="block text-xs font-semibold text-slate-700 mb-1">Settlement Cycle</label>
            <select id="bizCycle" value={cycle} onChange={(e) => setCycle(e.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              <option value="T+0">T+0 (Same Day Simulated)</option>
              <option value="T+1">T+1 (Next Business Day Simulated)</option>
              <option value="T+2">T+2</option>
            </select>
          </div>
          <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-md">
            Save Settings
          </button>
        </form>
      )}
    </div>
  );
}
