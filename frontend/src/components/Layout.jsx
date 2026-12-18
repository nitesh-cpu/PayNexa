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
  Terminal,
  LogOut,
  ShoppingCart,
} from 'lucide-react';
import { SimulatedBanner } from './SimulatedBanner.jsx';
import { apiRequest } from '../lib/api.js';

const MERCHANT_NAV = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/orders/new', label: 'Create Order & Checkout', icon: ShoppingCart },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/refunds', label: 'Refunds', icon: RotateCcw },
  { to: '/ledger', label: 'Ledger Explorer', icon: BookOpen },
  { to: '/settlements', label: 'Settlements', icon: Landmark },
  { to: '/webhooks', label: 'Webhook Center', icon: Webhook },
  { to: '/risk', label: 'Risk & Alerts', icon: ShieldAlert },
  { to: '/developer', label: 'Developer & Team', icon: KeyRound },
];

export function Layout({ user, merchants, activeMerchantId, onSwitchMerchant, onLogout, isAdminView = false }) {
  const navigate = useNavigate();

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
    <div className={`min-h-screen flex flex-col ${isAdminView ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'}`}>
      <SimulatedBanner dark={isAdminView} />
      <div className="flex flex-1 min-h-0">
        {/* Sidebar */}
        <aside
          aria-label="Primary Navigation"
          className={`w-64 shrink-0 border-r flex flex-col justify-between ${
            isAdminView ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div>
            <div className={`px-5 py-4 border-b ${isAdminView ? 'border-slate-800' : 'border-slate-200'}`}>
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold tracking-tight">PayNexa</span>
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${isAdminView ? 'bg-indigo-900 text-indigo-200' : 'bg-slate-100 text-slate-700'}`}>
                  {isAdminView ? 'OPS CONSOLE' : 'MERCHANT'}
                </span>
              </div>
              {!isAdminView && merchants?.length > 0 && (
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

            <nav className="p-3 space-y-1">
              {MERCHANT_NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                        isActive
                          ? isAdminView
                            ? 'bg-slate-800 text-white'
                            : 'bg-blue-50 text-blue-700'
                          : isAdminView
                            ? 'text-slate-300 hover:bg-slate-800/60'
                            : 'text-slate-700 hover:bg-slate-100'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}

              {(user?.platform_role === 'admin' || user?.platform_role === 'ops') && (
                <div className="pt-3 mt-3 border-t border-slate-200 dark:border-slate-800">
                  <NavLink
                    to="/admin"
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-indigo-600 text-white'
                          : isAdminView
                            ? 'text-indigo-300 hover:bg-slate-800'
                            : 'text-indigo-700 hover:bg-indigo-50'
                      }`
                    }
                  >
                    <Terminal className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Admin / Ops Console</span>
                  </NavLink>
                </div>
              )}
            </nav>
          </div>

          <div className={`p-4 border-t ${isAdminView ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="text-xs truncate opacity-80 mb-2">{user?.email}</div>
            <button
              type="button"
              onClick={handleLogout}
              className={`w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium border ${
                isAdminView
                  ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0 p-6 lg:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
