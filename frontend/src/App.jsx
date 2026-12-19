import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { apiRequest } from './lib/api.js';
import { MerchantLayout } from './components/MerchantLayout.jsx';
import { AdminLayout } from './components/AdminLayout.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { CreateOrderPage } from './pages/CreateOrderPage.jsx';
import { CheckoutPage } from './pages/CheckoutPage.jsx';
import { TransactionsPage } from './pages/TransactionsPage.jsx';
import { TransactionDetailPage } from './pages/TransactionDetailPage.jsx';
import { RefundsPage } from './pages/RefundsPage.jsx';
import { LedgerPage } from './pages/LedgerPage.jsx';
import { SettlementsPage } from './pages/SettlementsPage.jsx';
import { WebhooksPage } from './pages/WebhooksPage.jsx';
import { RiskPage } from './pages/RiskPage.jsx';
import { DeveloperPage } from './pages/DeveloperPage.jsx';
import { TeamPage, BusinessSettingsPage } from './pages/AccountPages.jsx';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage.jsx';
import { AdminMerchantsPage } from './pages/admin/AdminMerchantsPage.jsx';
import { AdminMerchantDetailPage } from './pages/admin/AdminMerchantDetailPage.jsx';
import {
  AdminHealthPage,
  AdminTransactionsPage,
  AdminRefundsPage,
  AdminSettlementsPage,
  AdminReconciliationPage,
  AdminRiskPage,
  AdminWebhooksPage,
  AdminAuditLogsPage,
} from './pages/admin/AdminOpsPages.jsx';
import {
  DevHealthPage,
  DevQueuesPage,
  DevErrorsPage,
  DevSimulatorPage,
  DevWebhooksPage,
} from './pages/dev/PlatformDevPages.jsx';

function getHomePath(user, merchants, activeMerchantId) {
  if (!user) return '/login';
  if (user.platform_role === 'admin' || user.platform_role === 'ops') return '/admin';
  if (user.platform_role === 'platform_developer') return '/dev';
  const active = merchants.find((m) => m.id === activeMerchantId) || merchants[0];
  if (active?.member_role === 'developer') return '/developer';
  return '/dashboard';
}
function RequirePlatform({ user, allowedRoles, children }) {
  console.log('[RequirePlatform Debug]', {
    path: window.location.pathname,
    userEmail: user?.email,
    platformRole: user?.platform_role,
    allowedRoles,
    isAllowed: allowedRoles.includes(user?.platform_role)
  });

  if (!user) return <Navigate to="/login" replace />;

  if (!allowedRoles.includes(user.platform_role)) {
    return <Navigate to="/" replace />;
  }

  return children;
}
function RequireMerchantRole({ user, activeRole, allowedRoles, children }) {
  if (!user) return <Navigate to="/login" replace />;
  if (user.platform_role === 'admin' || user.platform_role === 'ops') {
    return <Navigate to="/admin" replace />;
  }
  if (user.platform_role === 'platform_developer') {
    return <Navigate to="/dev" replace />;
  }
  if (allowedRoles && !allowedRoles.includes(activeRole)) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [merchants, setMerchants] = useState([]);
  const [activeMerchantId, setActiveMerchantId] = useState(localStorage.getItem('paynexa_merchant_id'));
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('paynexa_session_token');
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiRequest('/auth/me')
      .then((data) => {
        console.log('[AUTH RESTORE]', {
          user: data.user,
          platform_role: data.user?.platform_role,
          merchants: data.merchants,
        });

        setUser(data.user);
        setMerchants(data.merchants || []);

        const mid = data.active_merchant_id || data.merchants?.[0]?.id || '';
        setActiveMerchantId(mid);

        if (mid) localStorage.setItem('paynexa_merchant_id', mid);
      })
      .catch((error) => {
        console.error('[AUTH RESTORE ERROR]', error);
        localStorage.removeItem('paynexa_session_token');
        localStorage.removeItem('paynexa_merchant_id');
      })
      .finally(() => setCheckingAuth(false));
  }, []);

  function handleAuthenticated(data) {
    if (data.session_token) {
      localStorage.setItem('paynexa_session_token', data.session_token);
    }
    const list = data.merchants || (data.active_merchant ? [data.active_merchant] : []);
    const mid = data.active_merchant_id || list[0]?.id || '';
    if (mid) localStorage.setItem('paynexa_merchant_id', mid);
    setUser(data.user);
    setMerchants(list);
    setActiveMerchantId(mid);
  }

  async function handleSwitchMerchant(merchantId) {
    await apiRequest('/auth/switch-merchant', { method: 'POST', body: { merchant_id: merchantId } });
    localStorage.setItem('paynexa_merchant_id', merchantId);
    setActiveMerchantId(merchantId);
    window.location.reload();
  }

  function handleLogout() {
    localStorage.removeItem('paynexa_session_token');
    localStorage.removeItem('paynexa_merchant_id');
    setUser(null);
    setMerchants([]);
    setActiveMerchantId('');
  }

  if (checkingAuth) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading PayNexa...</div>;
  }

  const activeMerchant = merchants.find((m) => m.id === activeMerchantId) || merchants[0];
  const activeMerchantRole = activeMerchant?.member_role || 'owner';
  const homePath = getHomePath(user, merchants, activeMerchantId);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage onAuthenticated={handleAuthenticated} />} />
        <Route path="/checkout/:token" element={<CheckoutPage />} />
        <Route path="/" element={<Navigate to={homePath} replace />} />

        {/* Merchant Console (Light Theme) */}
        <Route
          element={
            <RequireMerchantRole user={user} activeRole={activeMerchantRole}>
              <MerchantLayout
                user={user}
                merchants={merchants}
                activeMerchantId={activeMerchantId}
                onSwitchMerchant={handleSwitchMerchant}
                onLogout={handleLogout}
              />
            </RequireMerchantRole>
          }
        >
          <Route path="/dashboard" element={<DashboardPage activeRole={activeMerchantRole} />} />
          <Route path="/orders/new" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'developer']}><CreateOrderPage /></RequireMerchantRole>} />
          <Route path="/transactions" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'finance_ops', 'support']}><TransactionsPage /></RequireMerchantRole>} />
          <Route path="/transactions/:id" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'finance_ops', 'support']}><TransactionDetailPage /></RequireMerchantRole>} />
          <Route path="/refunds" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'finance_ops', 'support']}><RefundsPage /></RequireMerchantRole>} />
          <Route path="/ledger" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'finance_ops']}><LedgerPage /></RequireMerchantRole>} />
          <Route path="/settlements" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'finance_ops']}><SettlementsPage /></RequireMerchantRole>} />
          <Route path="/risk" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'finance_ops', 'support']}><RiskPage /></RequireMerchantRole>} />
          <Route path="/developer" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'developer']}><DeveloperPage /></RequireMerchantRole>} />
          <Route path="/webhooks" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner', 'developer']}><WebhooksPage /></RequireMerchantRole>} />
          <Route path="/team" element={<TeamPage />} />
          <Route path="/settings" element={<RequireMerchantRole user={user} activeRole={activeMerchantRole} allowedRoles={['owner']}><BusinessSettingsPage /></RequireMerchantRole>} />
        </Route>

        {/* Platform Admin / Operations Console (Dark Theme) */}
        <Route
          element={
            <RequirePlatform user={user} allowedRoles={['admin', 'ops']}>
              <AdminLayout user={user} onLogout={handleLogout} />
            </RequirePlatform>
          }
        >
          <Route path="/admin" element={<AdminOverviewPage />} />
          <Route path="/admin/health" element={<AdminHealthPage />} />
          <Route path="/admin/merchants" element={<AdminMerchantsPage />} />
          <Route path="/admin/merchants/:id" element={<AdminMerchantDetailPage />} />
          <Route path="/admin/transactions" element={<AdminTransactionsPage />} />
          <Route path="/admin/refunds" element={<AdminRefundsPage />} />
          <Route path="/admin/settlements" element={<AdminSettlementsPage />} />
          <Route path="/admin/reconciliation" element={<AdminReconciliationPage />} />
          <Route path="/admin/risk" element={<AdminRiskPage />} />
          <Route path="/admin/webhooks" element={<AdminWebhooksPage />} />
          <Route path="/admin/audit-logs" element={<AdminAuditLogsPage />} />
        </Route>

        {/* Platform Developer Technical Workspace (Dark Theme) */}
        <Route
          element={
            <RequirePlatform user={user} allowedRoles={['platform_developer']}>
              <AdminLayout user={user} onLogout={handleLogout} />
            </RequirePlatform>
          }
        >
          <Route path="/dev" element={<DevHealthPage />} />
          <Route path="/dev/queues" element={<DevQueuesPage />} />
          <Route path="/dev/errors" element={<DevErrorsPage />} />
          <Route path="/dev/simulator" element={<DevSimulatorPage />} />
          <Route path="/dev/webhooks" element={<DevWebhooksPage />} />
        </Route>

        <Route path="*" element={<Navigate to={homePath} replace />} />
      </Routes>
    </BrowserRouter>
  );
}
