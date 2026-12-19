import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Activity,
  Building2,
  ArrowLeftRight,
  RotateCcw,
  Landmark,
  Scale,
  ShieldAlert,
  Webhook,
  ScrollText,
  Cpu,
  AlertTriangle,
  Sliders,
  LogOut,
} from 'lucide-react';
import { SimulatedBanner } from './SimulatedBanner.jsx';
import { apiRequest } from '../lib/api.js';

const ADMIN_SECTIONS = [
  {
    title: 'PLATFORM',
    items: [
      { to: '/admin', end: true, label: 'Platform Overview', icon: LayoutDashboard },
      { to: '/admin/health', label: 'System Health', icon: Activity },
    ],
  },
  {
    title: 'MERCHANT MANAGEMENT',
    items: [
      { to: '/admin/merchants', label: 'All Merchants', icon: Building2 },
    ],
  },
  {
    title: 'PAYMENT OPERATIONS',
    items: [
      { to: '/admin/transactions', label: 'Global Transactions', icon: ArrowLeftRight },
      { to: '/admin/refunds', label: 'Refund Monitoring', icon: RotateCcw },
      { to: '/admin/settlements', label: 'Settlements', icon: Landmark },
      { to: '/admin/reconciliation', label: 'Reconciliation', icon: Scale },
    ],
  },
  {
    title: 'RISK & SECURITY',
    items: [
      { to: '/admin/risk', label: 'Risk Monitoring', icon: ShieldAlert },
      { to: '/admin/webhooks', label: 'Webhook Monitoring', icon: Webhook },
      { to: '/admin/audit-logs', label: 'Audit Logs', icon: ScrollText },
    ],
  },
];

const DEV_SECTIONS = [
  {
    title: 'TECHNICAL MONITORING',
    items: [
      { to: '/dev', end: true, label: 'API & Worker Health', icon: Activity },
      { to: '/dev/queues', label: 'Queue Monitoring', icon: Cpu },
      { to: '/dev/errors', label: 'Error Diagnostics', icon: AlertTriangle },
    ],
  },
  {
    title: 'INTEGRATIONS',
    items: [
      { to: '/dev/simulator', label: 'Provider Simulator', icon: Sliders },
      { to: '/dev/webhooks', label: 'Webhook Diagnostics', icon: Webhook },
    ],
  },
];

export function AdminLayout({ user, onLogout }) {
  const navigate = useNavigate();
  const isPlatformDev = user?.platform_role === 'platform_developer';
  const sections = isPlatformDev ? DEV_SECTIONS : ADMIN_SECTIONS;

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
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <SimulatedBanner dark />
      <div className="flex flex-1 min-w-0">
        <aside
          aria-label={isPlatformDev ? 'Platform Developer Navigation' : 'Admin Console Navigation'}
          className="w-64 shrink-0 border-r border-slate-800 bg-slate-900 flex flex-col justify-between"
        >
          <div>
            <div className="px-5 py-4 border-b border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold tracking-tight text-white">PayNexa</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800 uppercase">
                  {isPlatformDev ? 'PLATFORM DEV' : 'ADMIN OPS'}
                </span>
              </div>
            </div>

            <nav className="p-3 space-y-5">
              {sections.map((section) => (
                <div key={section.title}>
                  <div className="px-3 mb-1.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    {section.title}
                  </div>
                  <div className="space-y-0.5">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          className={({ isActive }) =>
                            `flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                              isActive
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-300 hover:bg-slate-800/70'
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
              ))}
            </nav>
          </div>

          <div className="p-4 border-t border-slate-800">
            <div className="text-xs truncate text-slate-400 mb-2">{user?.email}</div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </aside>

        <main className="flex-1 min-w-0 p-6 lg:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
