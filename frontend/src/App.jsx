import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { apiRequest } from './lib/api.js';
import { Layout } from './components/Layout.jsx';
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
import { AdminConsolePage } from './pages/AdminConsolePage.jsx';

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
        setUser(data.user);
        setMerchants(data.merchants || []);
        const mid = data.active_merchant_id || data.merchants?.[0]?.id || '';
        setActiveMerchantId(mid);
        if (mid) localStorage.setItem('paynexa_merchant_id', mid);
      })
      .catch(() => {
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

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage onAuthenticated={handleAuthenticated} />} />
        <Route path="/checkout/:token" element={<CheckoutPage />} />

        <Route
          element={
            user ? (
              <Layout
                user={user}
                merchants={merchants}
                activeMerchantId={activeMerchantId}
                onSwitchMerchant={handleSwitchMerchant}
                onLogout={handleLogout}
              />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        >
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/orders/new" element={<CreateOrderPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/transactions/:id" element={<TransactionDetailPage />} />
          <Route path="/refunds" element={<RefundsPage />} />
          <Route path="/ledger" element={<LedgerPage />} />
          <Route path="/settlements" element={<SettlementsPage />} />
          <Route path="/webhooks" element={<WebhooksPage />} />
          <Route path="/risk" element={<RiskPage />} />
          <Route path="/developer" element={<DeveloperPage />} />
        </Route>

        <Route
          element={
            user ? (
              <Layout
                user={user}
                merchants={merchants}
                activeMerchantId={activeMerchantId}
                onSwitchMerchant={handleSwitchMerchant}
                onLogout={handleLogout}
                isAdminView
              />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        >
          <Route path="/admin" element={<AdminConsolePage />} />
        </Route>

        <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
      </Routes>
    </BrowserRouter>
  );
}
