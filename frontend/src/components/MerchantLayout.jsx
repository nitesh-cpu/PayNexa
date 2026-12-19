import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ArrowLeftRight,
  RotateCcw,
  BookOpen,
  Landmark,
  Webhook,
  ShieldAlert,
  KeyRound,
  Users,
  Settings,
  LogOut,
  ShoppingCart,
} from 'lucide-react';
import { SimulatedBanner } from './SimulatedBanner.jsx';
import { apiRequest } from '../lib/api.js';

const MERCHANT_SECTIONS = [
  {
    title: 'BUSINESS',
    items: [
      { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, roles: ['owner', 'developer', 'finance_ops', 'support'] },
      { to: '/orders/new', label: 'Orders & Checkout', icon: ShoppingCart, roles: ['owner', 'developer'] },
      { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight, roles: ['owner', 'finance_ops', 'support'] },
      { to: '/refunds', label: 'Refunds', icon: RotateCcw, roles: ['owner', 'finance_ops', 'support'] },
    ],
  },
  {
    title: 'FINANCE & OPERATIONS',
    items: [
      { to: '/ledger', label: 'Ledger Explorer', icon: BookOpen, roles: ['owner', 'finance_ops'] },
      { to: '/settlements', label: 'Settlements', icon: Landmark, roles: ['owner', 'finance_ops'] },
      { to: '/risk', label: 'Risk & Alerts', icon: ShieldAlert, roles: ['owner', 'finance_ops', 'support'] },
    ],
  },
  {
    title: 'DEVELOPERS',
    items: [
      { to: '/developer', label: 'API Keys', icon: KeyRound, roles: ['owner', 'developer'] },
      { to: '/webhooks', label: 'Webhook Center', icon: Webhook, roles: ['owner', 'developer'] },
    ],
  },
  {
    title: 'ACCOUNT',
    items: [
      { to: '/team', label: 'Team & Permissions', icon: Users, roles: ['owner', 'developer', 'finance_ops', 'support'] },
      { to: '/settings', label: 'Business Settings', icon: Settings, roles: ['owner'] },
    ],
  },
];

export function MerchantLayout({ user, merchants, activeMerchantId, onSwitchMerchant, onLogout }) {
  const navigate = useNavigate();
  const activeMerchant = merchants?.find((m) => m.id === activeMerchantId);
  const activeRole = activeMerchant?.member_role || 'owner';

  async function handleLogout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    onLogout();
    navigate('/login');
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <SimulatedBanner />
      <div className="flex flex-1 min-w-0">
        <aside
          aria-label="Merchant Console Navigation"
          className="w-64 shrink-0 border-r border-slate-200 bg-white flex flex-col justify-between"
        >
          <div>
            <div className="px-5 py-4 border-b border-slate-200">
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold tracking-tight text-slate-900">PayNexa</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 uppercase">
                  {activeRole.replace('_', ' ')}
                </span>
              </div>
              {merchants?.length > 0 && (
                <div className="mt-3">
                  <label htmlFor="merchant-switcher" className="sr-only">Active Merchant</label>
                  <select
                    id="merchant-switcher"
                    value={activeMerchantId || ''}
                    onChange={(e) => onSwitchMerchant(e.target.value)}
                    className="w-full text-xs rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {merchants.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.business_name} ({m.member_role})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <nav className="p-3 space-y-5">
              {MERCHANT_SECTIONS.map((section) => {
                const visibleItems = section.items.filter((item) => item.roles.includes(activeRole));
                if (visibleItems.length === 0) return null;
                return (
                  <div key={section.title}>
                    <div className="px-3 mb-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                      {section.title}
                    </div>
                    <div className="space-y-0.5">
                      {visibleItems.map((item) => {
                        const Icon = item.icon;
                        return (
                          <NavLink
                            key={item.to}
                            to={item.to}
                            className={({ isActive }) =>
                              `flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                                isActive
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'text-slate-700 hover:bg-slate-100'
                              }`
                            }
                          >
                            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{item.label}</span>
                          </NavLink>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
          </div>

          <div className="p-4 border-t border-slate-200">
            <div className="text-xs truncate text-slate-600 mb-2">{user?.email}</div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </aside>

        <main className="flex-1 min-w-0 p-6 lg:p-8 overflow-y-auto">
          {!activeMerchantId && merchants?.length === 0 ? (
            <div className="max-w-lg mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center space-y-2">
              <h2 className="text-base font-semibold text-slate-900">No Merchant Account Linked</h2>
              <p className="text-sm text-slate-600">
                Your account does not belong to any merchant workspace yet. Contact your merchant owner for an invitation.
              </p>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
    </div>
  );
}
