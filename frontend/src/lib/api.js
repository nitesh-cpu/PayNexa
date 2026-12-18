const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export function formatMoney(amountMinor, currency = 'INR') {
  const major = Number(amountMinor || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(major);
}

export function formatUtcDate(isoString) {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export async function apiRequest(path, { method = 'GET', body, headers = {} } = {}) {
  const token = localStorage.getItem('paynexa_session_token');
  const activeMerchantId = localStorage.getItem('paynexa_merchant_id');

  const reqHeaders = {
    'Content-Type': 'application/json',
    ...headers,
  };
  if (token) reqHeaders['Authorization'] = `Bearer ${token}`;
  if (activeMerchantId) reqHeaders['X-Merchant-Id'] = activeMerchantId;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: reqHeaders,
    credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message = data?.error?.message || `Request failed (${res.status})`;
    const err = new Error(message);
    err.code = data?.error?.code || 'REQUEST_FAILED';
    err.requestId = data?.error?.request_id;
    err.status = res.status;
    throw err;
  }

  return data;
}
