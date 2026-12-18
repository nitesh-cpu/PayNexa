# PayNexa — Independent Engineering Code Review Preparation Report

> **Purpose:** Complete technical dossier of the actual current PayNexa codebase for independent engineering review, prepared against [PayNexa_SRS_v1.1.pdf](../PayNexa_SRS_v1.1.pdf) and [PayNexa_HLD.md](../PayNexa_HLD.md).  
> **Scope Note:** All statements below are verified directly against the current source files on disk. Missing features are marked **NOT IMPLEMENTED**, and unexecuted runtime checks are marked **NOT VERIFIED**.

---

## 1. Complete Project Structure

### 1.1 Folder and File Tree (excluding `node_modules/` and `frontend/dist/`)

```text
PayNexa/
├── .env.example
├── docker-compose.yml
├── PayNexa_HLD.md
├── PayNexa_SRS_v1.1.pdf
├── README.md
├── docs/
│   └── PayNexa_Code_Review_Prep.md
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── package-lock.json
│   ├── src/
│   │   ├── app.js
│   │   ├── server.js
│   │   ├── config/
│   │   │   └── env.js
│   │   ├── db/
│   │   │   ├── migrate.js
│   │   │   ├── pool.js
│   │   │   ├── seed.js
│   │   │   └── migrations/
│   │   │       ├── 001_initial_schema.sql
│   │   │       └── 002_simulator_records.sql
│   │   ├── middleware/
│   │   │   ├── auth.js
│   │   │   ├── idempotency.js
│   │   │   └── requestContext.js
│   │   ├── modules/
│   │   │   ├── admin/admin.routes.js
│   │   │   ├── audit/audit.service.js
│   │   │   ├── auth/auth.routes.js
│   │   │   ├── ledger/
│   │   │   │   ├── ledger.routes.js
│   │   │   │   └── ledger.service.js
│   │   │   ├── merchants/merchants.routes.js
│   │   │   ├── orders/orders.routes.js
│   │   │   ├── outbox/outbox.service.js
│   │   │   ├── payments/paymentEngine.js
│   │   │   ├── provider/
│   │   │   │   ├── providerAdapter.js
│   │   │   │   └── simulatorProvider.js
│   │   │   ├── reconciliation/
│   │   │   │   ├── reconciliation.routes.js
│   │   │   │   └── reconciliation.service.js
│   │   │   ├── refunds/refunds.routes.js
│   │   │   ├── reports/reports.routes.js
│   │   │   ├── risk/
│   │   │   │   ├── risk.routes.js
│   │   │   │   └── risk.service.js
│   │   │   ├── settlements/
│   │   │   │   ├── settlements.routes.js
│   │   │   │   └── settlements.service.js
│   │   │   ├── transactions/transactions.routes.js
│   │   │   └── webhooks/webhooks.routes.js
│   │   ├── utils/
│   │   │   ├── crypto.js
│   │   │   ├── errors.js
│   │   │   └── logger.js
│   │   └── workers/
│   │       ├── index.js
│   │       ├── outboxPublisher.js
│   │       ├── queues.js
│   │       ├── recoveryWorker.js
│   │       └── webhookWorker.js
│   └── tests/
│       ├── idempotency.test.js
│       ├── ledger.test.js
│       ├── paymentEngine.test.js
│       └── settlementsAndRecon.test.js
└── frontend/
    ├── Dockerfile
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── postcss.config.js
    ├── tailwind.config.js
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── index.css
        ├── main.jsx
        ├── components/
        │   ├── Layout.jsx
        │   ├── SimulatedBanner.jsx
        │   └── StatusBadge.jsx
        ├── lib/
        │   └── api.js
        └── pages/
            ├── AdminConsolePage.jsx
            ├── CheckoutPage.jsx
            ├── CreateOrderPage.jsx
            ├── DashboardPage.jsx
            ├── DeveloperPage.jsx
            ├── LedgerPage.jsx
            ├── LoginPage.jsx
            ├── RefundsPage.jsx
            ├── RiskPage.jsx
            ├── SettlementsPage.jsx
            ├── TransactionDetailPage.jsx
            ├── TransactionsPage.jsx
            └── WebhooksPage.jsx
```

### 1.2 Dependencies & Usage

**Backend (`backend/package.json` — ESM `"type": "module"`):**
- `express` (`^4.21.2`): HTTP routing and middleware pipeline.
- `pg` (`^8.13.3`): PostgreSQL connection pool and explicit ACID transactions (`BEGIN`/`COMMIT`/`ROLLBACK`).
- `ioredis` (`^5.5.0`) + `bullmq` (`^5.40.0`): Redis-backed background job queues (`paynexa-webhooks`, `paynexa-risk`, `paynexa-reconciliation`).
- `bcryptjs` (`^2.4.3`): Pure-JS password hashing (work factor 10).
- `zod` (`^3.24.2`): Request body validation and normalization.
- `helmet` (`^8.0.0`), `cors` (`^2.8.5`), `cookie-parser` (`^1.4.7`), `express-rate-limit` (`^7.5.0`): Security headers, CORS, cookie parsing, and `/api/v1` rate limiting (300 req/min).
- `dotenv` (`^16.4.7`): Loads `.env` configuration.
- `supertest` (`^7.0.0`, `devDependencies`): Installed for API tests, **but no Supertest integration tests are currently written**.

**Frontend (`frontend/package.json`):**
- `react` (`^18.3.1`), `react-dom` (`^18.3.1`), `react-router-dom` (`^7.1.1`): SPA routing and UI rendering.
- `lucide-react` (`^0.469.0`): UI icons.
- `tailwindcss` (`^3.4.17`), `postcss` (`^8.4.49`), `autoprefixer` (`^10.4.20`), `vite` (`^7.3.8` resolved via lockfile), `@vitejs/plugin-react` (`^4.3.4`): Styling and Vite bundler/dev proxy (`/api` -> `http://localhost:4000`).

---

## 2. Database Review

### 2.1 Tables, Relationships, Constraints & Indexes
- **Identity & Access:** `users`, `user_sessions` (FK `user_id`), `password_reset_tokens` (FK `user_id`), `merchants` (FK `owner_user_id`), `merchant_members` (unique `(merchant_id, user_id)`, roles `owner|developer|finance_ops`), `api_keys` (unique `key_prefix`, mode `'test'` only).
- **Orders & Payments:** `orders` (unique `(merchant_id, merchant_order_ref)`, `amount_minor > 0`), `checkout_sessions` (unique `token_hash`), `payment_attempts` (unique `(order_id, attempt_no)`, partial unique `(provider, provider_reference)`), `payment_transactions` (unique `order_id`, unique `payment_attempt_id`, `CHECK (refunded_minor >= 0 AND refunded_minor <= amount_minor)`), `refunds` (`amount_minor > 0`).
- **Double-Entry Ledger:** `ledger_accounts` (unique `(COALESCE(merchant_id, zero_uuid), account_code, currency)`), `ledger_journals`, `ledger_entries` (`CHECK ((debit_minor > 0 AND credit_minor = 0) OR (credit_minor > 0 AND debit_minor = 0))`).
- **Settlements:** `settlement_batches`, `settlement_items` with partial unique index `idx_settlement_items_active_source (source_type, source_id) WHERE is_active = TRUE`.
- **Webhooks & Outbox:** `webhook_endpoints`, `webhook_events`, `webhook_deliveries` (unique `(event_id, endpoint_id)`), `outbox_events`.
- **Reconciliation, Risk, Audit, Idempotency, Simulator:** `reconciliation_runs`, `reconciliation_exceptions`, `risk_alerts`, `audit_logs`, `idempotency_records` (unique `(merchant_id, operation_type, key)`), `simulator_configs`, and `simulator_provider_records` (in `002_simulator_records.sql`).

### 2.2 Financial Invariants Enforced
1. **Integer Minor Units:** All monetary values use `BIGINT` in paise (`INR`), never floating point.
2. **No Over-Capture:** `payment_transactions.order_id` is `UNIQUE`, and `recordProviderPaymentOutcome` checks `order.status !== 'paid'` under `FOR UPDATE`.
3. **No Over-Refund:** `refunds.routes.js` locks `payment_transactions` `FOR UPDATE`, sums in-flight refunds, and `payment_transactions` enforces `refunded_minor <= amount_minor`.
4. **Balanced Append-Only Ledger:** `validateBalancedJournalLines()` in `ledger.service.js` verifies `BigInt` sum of debits equals credits in the same currency before inserting `ledger_journals` + `ledger_entries`.
5. **Single Active Settlement Allocation:** Partial unique index `idx_settlement_items_active_source` prevents any `payment_transaction` or `refund` from entering multiple active batches.

### 2.3 Complete SQL Migration Files

#### `backend/src/db/migrations/001_initial_schema.sql`
```sql
-- PayNexa Initial Schema (SRS v1.1)
-- PostgreSQL is the authoritative financial source of truth.
-- All monetary amounts are stored as BIGINT in integer minor units (e.g. paise for INR).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Identity, RBAC & Merchant Accounts
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  platform_role TEXT NOT NULL DEFAULT 'user' CHECK (platform_role IN ('user', 'admin', 'ops')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  active_merchant_id UUID,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE merchants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id),
  business_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'suspended', 'closed')),
  country TEXT NOT NULL DEFAULT 'IN',
  default_currency TEXT NOT NULL DEFAULT 'INR',
  settlement_cycle TEXT NOT NULL DEFAULT 'T+1' CHECK (settlement_cycle IN ('T+0', 'T+1', 'T+2')),
  fee_bps INTEGER NOT NULL DEFAULT 0 CHECK (fee_bps >= 0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE merchant_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'developer', 'finance_ops')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'revoked')),
  invited_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, user_id)
);

CREATE TABLE api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL UNIQUE,
  secret_hash TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('test')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

-- 2. Orders, Checkout & Payment Lifecycle
CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  merchant_order_ref TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'checkout_open', 'processing', 'paid', 'failed', 'cancelled', 'expired')),
  idempotency_key TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, merchant_order_ref)
);

CREATE TABLE checkout_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'expired', 'cancelled')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payment_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  attempt_no INTEGER NOT NULL CHECK (attempt_no > 0),
  provider TEXT NOT NULL DEFAULT 'simulator',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('upi', 'card', 'netbanking', 'wallet')),
  provider_reference TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'submitted', 'pending', 'succeeded', 'failed', 'unknown', 'cancelled')),
  request_id TEXT NOT NULL,
  failure_code TEXT,
  failure_reason TEXT,
  recovery_attempts INTEGER NOT NULL DEFAULT 0,
  next_recovery_at TIMESTAMPTZ,
  provider_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, attempt_no)
);

CREATE UNIQUE INDEX idx_payment_attempts_provider_ref
  ON payment_attempts (provider, provider_reference)
  WHERE provider_reference IS NOT NULL;

CREATE TABLE payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  payment_attempt_id UUID NOT NULL UNIQUE REFERENCES payment_attempts(id),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'succeeded' CHECK (status IN ('succeeded', 'partially_refunded', 'refunded')),
  refunded_minor BIGINT NOT NULL DEFAULT 0 CHECK (refunded_minor >= 0 AND refunded_minor <= amount_minor),
  succeeded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_transaction_id UUID NOT NULL REFERENCES payment_transactions(id),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'processing', 'succeeded', 'failed', 'cancelled')),
  idempotency_key TEXT,
  reason TEXT NOT NULL,
  actor_id UUID REFERENCES users(id),
  provider_refund_ref TEXT,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Double-Entry Ledger (Append-Only)
CREATE TABLE ledger_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID REFERENCES merchants(id),
  account_code TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'revenue', 'expense')),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_ledger_accounts_merchant_code
  ON ledger_accounts (COALESCE(merchant_id, '00000000-0000-0000-0000-000000000000'::uuid), account_code, currency);

CREATE TABLE ledger_journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('payment', 'refund', 'fee', 'settlement', 'adjustment')),
  source_id UUID NOT NULL,
  journal_type TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'rejected')),
  posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id UUID NOT NULL REFERENCES ledger_journals(id),
  account_id UUID NOT NULL REFERENCES ledger_accounts(id),
  debit_minor BIGINT NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
  credit_minor BIGINT NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
  currency TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((debit_minor > 0 AND credit_minor = 0) OR (credit_minor > 0 AND debit_minor = 0))
);

-- 4. Settlements
CREATE TABLE settlement_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  settlement_cycle TEXT NOT NULL DEFAULT 'T+1',
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'under_review', 'processing', 'paid_simulated', 'failed', 'cancelled')),
  gross_minor BIGINT NOT NULL DEFAULT 0,
  refunds_minor BIGINT NOT NULL DEFAULT 0,
  fees_minor BIGINT NOT NULL DEFAULT 0,
  adjustments_minor BIGINT NOT NULL DEFAULT 0,
  net_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  rule_version TEXT NOT NULL DEFAULT 'v1.0',
  provider_payout_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE settlement_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_batch_id UUID NOT NULL REFERENCES settlement_batches(id) ON DELETE CASCADE,
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('payment_transaction', 'refund', 'fee', 'adjustment')),
  source_id UUID NOT NULL,
  amount_minor BIGINT NOT NULL,
  item_type TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_settlement_items_active_source
  ON settlement_items (source_type, source_id)
  WHERE is_active = TRUE;

-- 5. Webhooks & Transactional Outbox
CREATE TABLE webhook_endpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  secret_encrypted TEXT NOT NULL,
  secret_preview TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  subscribed_events JSONB NOT NULL DEFAULT '["*"]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES webhook_events(id) ON DELETE CASCADE,
  endpoint_id UUID NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'retrying', 'delivered', 'dead_letter')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ DEFAULT NOW(),
  last_response_code INTEGER,
  last_duration_ms INTEGER,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, endpoint_id)
);

CREATE TABLE outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  aggregate_type TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  event_version INTEGER NOT NULL DEFAULT 1,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'published', 'failed')),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Reconciliation, Risk, Audit & Idempotency
CREATE TABLE reconciliation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID REFERENCES merchants(id),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  matched_count INTEGER NOT NULL DEFAULT 0,
  exception_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE reconciliation_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES reconciliation_runs(id) ON DELETE CASCADE,
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  exception_type TEXT NOT NULL CHECK (exception_type IN ('missing_provider_record', 'missing_ledger_entry', 'amount_mismatch', 'status_mismatch', 'duplicate_record')),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  related_refs JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'dismissed')),
  assigned_to UUID REFERENCES users(id),
  resolution_note TEXT,
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE risk_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  transaction_id UUID REFERENCES payment_transactions(id),
  payment_attempt_id UUID REFERENCES payment_attempts(id),
  rule_id TEXT NOT NULL,
  ml_score NUMERIC(5,4),
  ml_model_version TEXT,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  explanation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved', 'false_positive')),
  reviewed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id),
  actor_type TEXT NOT NULL DEFAULT 'user' CHECK (actor_type IN ('user', 'api_key', 'system', 'worker')),
  merchant_id UUID REFERENCES merchants(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE idempotency_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  operation_type TEXT NOT NULL,
  key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER,
  response_snapshot JSONB,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, operation_type, key)
);

CREATE TABLE simulator_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID UNIQUE REFERENCES merchants(id),
  default_scenario TEXT NOT NULL DEFAULT 'auto' CHECK (default_scenario IN ('auto', 'success', 'decline', 'pending', 'timeout', 'network_error', 'provider_downtime')),
  latency_ms INTEGER NOT NULL DEFAULT 120 CHECK (latency_ms >= 0 AND latency_ms <= 10000),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Performance Indexes (SRS 7.3)
CREATE INDEX idx_orders_merchant_created ON orders (merchant_id, created_at DESC);
CREATE INDEX idx_orders_merchant_status ON orders (merchant_id, status);
CREATE INDEX idx_payment_attempts_order ON payment_attempts (order_id);
CREATE INDEX idx_payment_attempts_recovery ON payment_attempts (status, next_recovery_at) WHERE status IN ('pending', 'unknown');
CREATE INDEX idx_payment_txns_merchant_created ON payment_transactions (merchant_id, created_at DESC);
CREATE INDEX idx_payment_txns_merchant_status ON payment_transactions (merchant_id, status);
CREATE INDEX idx_refunds_payment_txn ON refunds (payment_transaction_id);
CREATE INDEX idx_ledger_journals_source ON ledger_journals (source_type, source_id);
CREATE INDEX idx_ledger_entries_journal ON ledger_entries (journal_id);
CREATE INDEX idx_webhook_deliveries_next_attempt ON webhook_deliveries (status, next_attempt_at) WHERE status IN ('pending', 'retrying');
CREATE INDEX idx_outbox_pending ON outbox_events (status, created_at) WHERE status = 'pending';
CREATE INDEX idx_recon_exceptions_status ON reconciliation_exceptions (merchant_id, status);
CREATE INDEX idx_risk_alerts_merchant_status ON risk_alerts (merchant_id, status);
CREATE INDEX idx_audit_logs_merchant_created ON audit_logs (merchant_id, created_at DESC);
```

#### `backend/src/db/migrations/002_simulator_records.sql`
```sql
-- Simulated Provider Records (representing the external provider's independent statement)
-- Used by the Reconciliation Engine to compare Provider Statement vs PayNexa Transactions vs Ledger Journals.

CREATE TABLE IF NOT EXISTS simulator_provider_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  provider_reference TEXT NOT NULL UNIQUE,
  order_id UUID,
  record_type TEXT NOT NULL CHECK (record_type IN ('payment', 'refund')),
  amount_minor BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'pending')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sim_provider_records_merchant ON simulator_provider_records (merchant_id, created_at DESC);
```

---

## 3. Backend Implementation & API Catalogue

Entrypoint: `backend/src/server.js` -> `createApp()` in `backend/src/app.js`.  
All `/api/v1` endpoints return JSON with ISO 8601 UTC timestamps, integer minor units, and `{ error: { code, message, request_id } }` on failure (`errorHandler` in `backend/src/utils/errors.js`).

| Method & Path | Auth & Role Scope | Purpose |
| :--- | :--- | :--- |
| `GET /healthz` | Public | API liveness check (`simulated_mode: true`) |
| `POST /api/v1/auth/register` | Public | Register user + optional merchant + session |
| `POST /api/v1/auth/login` | Public | Email/password login, sets `paynexa_session` cookie + returns token |
| `POST /api/v1/auth/logout` | Session | Revokes active session in `user_sessions` |
| `GET /api/v1/auth/me` | Session | Current user + merchant memberships |
| `POST /api/v1/auth/switch-merchant` | Session | Updates `active_merchant_id` on session |
| `POST /api/v1/auth/password-reset/request` | Public | Creates single-use `password_reset_tokens` row |
| `POST /api/v1/auth/password-reset/confirm` | Public | Resets password & revokes all user sessions |
| `POST /api/v1/merchants` | Session | Create additional merchant |
| `GET /api/v1/merchants/current` | Session + Member | Get active merchant profile |
| `PATCH /api/v1/merchants/current` | Session + `owner` | Update profile / `settlement_cycle` |
| `GET /api/v1/merchants/team` | Session + Member | List merchant team members |
| `POST /api/v1/merchants/team/invite` | Session + `owner` | Invite/upsert member with scoped role |
| `GET /api/v1/merchants/api-keys` | Session + `owner\|developer` | List test API key metadata |
| `POST /api/v1/merchants/api-keys` | Session + `owner\|developer` | Create test API key (secret returned once) |
| `POST /api/v1/merchants/api-keys/:id/revoke` | Session + `owner\|developer` | Revoke API key |
| `POST /api/v1/orders` | Session/API Key + `owner\|developer` | Create order (idempotent, INR only) |
| `GET /api/v1/orders` & `/:id` | Session/API Key + Member | List/get order + attempts + txn |
| `POST /api/v1/checkout-sessions` | Session/API Key + `owner\|developer` | Create hosted checkout session |
| `GET /api/v1/checkout/:token` | Checkout Token | Fetch hosted checkout details |
| `POST /api/v1/checkout/:token/pay` | Checkout Token | Execute simulated payment (`Tx1 -> Provider -> Tx2`) |
| `GET /api/v1/transactions` | Session/API Key + Member | Cursor-paginated transaction list |
| `GET /api/v1/transactions/export.csv` | Session/API Key + Member | Formula-escaped CSV export |
| `GET /api/v1/payments/:id` | Session/API Key + Member | Full detail: attempts, refunds, ledger, webhooks |
| `POST /api/v1/payments/:id/refunds` | Session/API Key + `owner\|finance_ops` | Idempotent full/partial refund |
| `GET /api/v1/refunds` & `/:id` | Session/API Key + Member | List/get refunds |
| `GET /api/v1/ledger/accounts` & `/journals` | Session/API Key + `owner\|finance_ops` | Account balances & double-entry journals |
| `GET /api/v1/settlements` & `/:id` | Session/API Key + `owner\|finance_ops` | Settlement batches & items |
| `POST /api/v1/settlements/run` | Session/API Key + `owner\|finance_ops` | Calculate simulated settlement batch |
| `GET/POST /api/v1/webhooks/endpoints` | Session/API Key + `owner\|developer` | List/register HTTPS webhook endpoints |
| `GET /api/v1/webhooks/deliveries` | Session/API Key + `owner\|developer` | List delivery attempts & status |
| `POST /api/v1/webhooks/deliveries/:id/replay` | Session/API Key + `owner\|developer` | Re-queue webhook delivery |
| `GET/POST /api/v1/reconciliation-runs` | Session + `admin\|ops` | List/start reconciliation run |
| `GET /api/v1/reconciliation-exceptions` | Session + `admin\|ops` | List reconciliation exceptions |
| `POST /api/v1/reconciliation-exceptions/:id/resolve` | Session + `admin\|ops` | Resolve exception with audit log |
| `GET /api/v1/risk/alerts` | Session/API Key + Member | List risk alerts |
| `POST /api/v1/risk/alerts/:id/review` | Session/API Key + `owner\|finance_ops` | Acknowledge/resolve/false_positive |
| `GET /api/v1/reports/summary` | Session/API Key + Member | 30d/custom summary metrics |
| `GET /api/v1/admin/health` | Session + `admin\|ops` | DB/outbox/DLQ/simulator health |
| `GET /api/v1/admin/merchants` | Session + `admin\|ops` | List all merchants |
| `PATCH /api/v1/admin/merchants/:id/status` | Session + `admin` | Suspend/activate/close merchant |
| `PUT /api/v1/admin/simulator` | Session + `admin\|ops` | Configure default simulator scenario/latency |
| `POST /api/v1/admin/simulator/inject-mismatch` | Session + `admin\|ops` | Inject orphan provider record for recon QA |
| `GET /api/v1/admin/audit-logs` | Session + `admin\|ops` | View append-only audit trail |

---

## 4. Critical Financial Flows (Code-Level Walkthrough)

1. **Order Creation & Checkout (`orders.routes.js`):** `POST /orders` validates `amount_minor > 0` and `currency === 'INR'`, executes inside `executeIdempotent`, verifies merchant `status === 'active'`, and inserts into `orders`. `POST /checkout-sessions` locks the order `FOR UPDATE`, rejects if `paid`, generates a random `chk_` token, stores `sha256(token)` in `checkout_sessions`, and transitions `created -> checkout_open`.
2. **Payment Processing (`orders.routes.js` + `paymentEngine.js`):**
   - `Tx1`: Locks `orders FOR UPDATE`, checks `paid` and expiry, inserts `payment_attempts` (`submitted`), updates `orders` to `processing`. Commits before external call.
   - Provider Call: `getProviderAdapter('simulator').createPayment(...)` simulates latency and returns normalized outcome (`succeeded`, `failed`, `pending`, `unknown`).
   - `Tx2`: `recordProviderPaymentOutcome()` locks `payment_attempts` and `orders`, validates state transitions, and on `succeeded` atomically updates attempt/order/session, inserts `payment_transactions`, posts `postPaymentJournal()`, and inserts `outbox_events`.
3. **Provider Timeout & Recovery (`simulatorProvider.js` + `recoveryWorker.js`):** On `timeout`, `SimulatorProvider` writes a `succeeded` record to `simulator_provider_records` but returns `outcome: 'unknown'` (`SIM_PROVIDER_TIMEOUT`). `Tx2` sets `next_recovery_at = NOW() + 5000ms`. `runPaymentRecoveryCycle()` polls `pending`/`unknown` attempts, calls `adapter.getPaymentStatus()` **first**, and if `succeeded` calls `recordProviderPaymentOutcome()` to finalize payment + ledger atomically.
4. **Double-Entry Ledger (`ledger.service.js`):** `postPaymentJournal` debits `CLEARING_ASSET` and credits `MERCHANT_PAYABLE`. `postRefundJournal` posts the inverse compensating entry. `postSettlementJournal` debits `MERCHANT_PAYABLE` and credits `SETTLEMENT_CLEARING`. `validateBalancedJournalLines` enforces `BigInt` equality and same currency.
5. **Full & Partial Refunds (`refunds.routes.js`):** Uses `executeIdempotent`, locks `payment_transactions FOR UPDATE`, sums `requested`/`processing` refunds, checks `computeRemainingRefundable`, inserts `processing` refund (`Tx1`), calls `adapter.createRefund()`, and in `Tx2` updates `refunded_minor`, posts compensating journal, inserts `outbox_events`, and writes `audit_logs`.
6. **T+1 Settlements (`settlements.service.js`):** `runSettlementForMerchant` locks merchant and eligible unsettled `payment_transactions` & `refunds` (`NOT EXISTS` active `settlement_items`), calculates `gross - refunds - fees` (`fee_bps = 0` default), creates `settlement_batches`, inserts `settlement_items`, posts settlement ledger journal if `netMinor > 0`, and inserts outbox event.
7. **Reconciliation (`reconciliation.service.js`):** `executeReconciliationRun` compares `payment_transactions` (`succeeded_at` in period), `simulator_provider_records` (`record_type = 'payment'`), and `ledger_journals` (`source_type = 'payment'`), classifying discrepancies via `classifyReconciliationDiscrepancy()` into `reconciliation_exceptions`.
8. **Idempotency (`idempotency.js`):** Serializes concurrent duplicate keys using `FOR UPDATE` on `idempotency_records`, rejects payload mismatches with `422`, and replays completed snapshots.

---

## 5. Background Workers (`backend/src/workers/`)

- **Outbox Publisher (`outboxPublisher.js`):** Polls `outbox_events WHERE status = 'pending' FOR UPDATE SKIP LOCKED` every 2s, creates `webhook_events` + `webhook_deliveries`, marks `outbox_events` `'published'`, and enqueues BullMQ jobs (`paynexa-webhooks`, `paynexa-risk`).
- **Webhook Worker (`webhookWorker.js`):** BullMQ worker (concurrency 5) decrypts `secret_encrypted` (`decryptSecret`), signs `${timestamp}.${rawBody}` with HMAC-SHA256, POSTs with 5s `AbortController` timeout, retries with `min(60000, 1000 * 2^attempt) + jitter`, and moves exhausted deliveries (`>= 5`) to `dead_letter`.
- **Recovery Worker (`recoveryWorker.js`):** Polls every 5s, queries provider status first, retries with `min(60000, 2000 * 2^nextCount) + jitter` up to `recoveryMaxAttempts` (4).
- **Failure / Race Risks Identified:**
  1. `outboxPublisher.js` marks rows `'published'` inside `withTransaction` *before* `webhookQueue.add()`. If Redis is unavailable or the process crashes right after commit, those events will not be re-polled.
  2. `recoveryWorker.js` does not use `FOR UPDATE SKIP LOCKED` when selecting attempts, so multiple worker replicas could issue redundant `getPaymentStatus()` calls concurrently (though `recordProviderPaymentOutcome` itself is safe via `FOR UPDATE`).
  3. `reconQueue` worker is defined in `workers/index.js`, **but no automated cron/repeat scheduler is registered** for reconciliation or settlements.

---

## 6. Security Review

- **Implemented Controls:**
  - `bcryptjs` password hashing (cost 10); single-use `password_reset_tokens`.
  - API keys (`pnx_test_<hex>.<hex>`) hashed with `HMAC_PEPPER` via SHA-256; secrets shown only at creation.
  - Webhook secrets encrypted at rest with AES-256-GCM (`encryptSecret`/`decryptSecret` in `crypto.js`) using SHA-256 of `SESSION_SECRET`.
  - Parameterized SQL queries (`$1, $2, ...`) everywhere; `zod` input validation; `helmet` + `express-rate-limit`; secret redaction in `logger.js`.
- **Identified Security Weaknesses:**
  1. **No explicit CSRF token middleware:** Cookie-based sessions rely solely on `sameSite: 'lax'` without a CSRF token check on state-changing routes.
  2. **Session token stored in `localStorage`:** `frontend/src/lib/api.js` reads `paynexa_session_token` from `localStorage` (XSS exposure risk), alongside the `HttpOnly` cookie.
  3. **API Keys bypass role checks:** In `auth.js` (`requireMerchantScope`), `if (req.authType === 'api_key') return next();` allows any active API key to invoke `owner`/`finance_ops` routes like refunds without scoped key permissions.
  4. **Webhook SSRF gap:** `webhooks.routes.js` allows any `https://` URL without blocking internal/metadata IPs (`127.0.0.1`, `169.254.169.254`, private CIDRs) after DNS resolution.
  5. **Password Reset Token in non-production response:** `auth.routes.js` returns `simulated_reset_token` in JSON when `NODE_ENV !== 'production'`.

---

## 7. Frontend Review (`frontend/src/`)

- **Implemented Pages:** `LoginPage` (login/register), `DashboardPage` (30d summary + open risk alerts), `CreateOrderPage`, `CheckoutPage` (hosted checkout with UPI/Card/NetBanking/Wallet + scenario selector + `SimulatedBanner`), `TransactionsPage` (search, status filter, CSV export), `TransactionDetailPage` (attempts, ledger journals, webhooks, refund form), `RefundsPage`, `LedgerPage` (account totals + journals), `SettlementsPage` (batch list + run button), `WebhooksPage` (register endpoint, deliveries, replay), `RiskPage` (alerts + acknowledge/resolve), `DeveloperPage` (API keys + team invite), `AdminConsolePage` (dark theme: health, simulator config, recon exceptions, merchants, audit logs).
- **Incomplete UI Features & Missing States:**
  1. **Password Reset UI:** **NOT IMPLEMENTED** (backend endpoints exist, no frontend route/page).
  2. **Merchant Profile Edit UI (`PATCH /api/v1/merchants/current`):** **NOT IMPLEMENTED**.
  3. **Settlement Batch Detail Drill-down (`GET /api/v1/settlements/:id`):** **NOT IMPLEMENTED** in `SettlementsPage.jsx`.
  4. **Transactions Cursor Pagination & Date Filters:** Backend supports `cursor`, `from`, `to`, but `TransactionsPage.jsx` has no date-range inputs or "Load More" pagination controls.
  5. **Reconciliation Run History & `investigating`/`dismissed` Actions:** `AdminConsolePage.jsx` does not display `reconciliation_runs` history and only has a "Resolve" action.
  6. **Native Dialogs:** `TransactionDetailPage.jsx`, `DeveloperPage.jsx`, and `AdminConsolePage.jsx` use `window.confirm`/`window.prompt` instead of accessible modal dialogs.
  7. **CSV Export Auth:** `<a href="/api/v1/transactions/export.csv">` relies on `paynexa_session` cookie (works same-origin, would fail if cookie is absent).

---

## 8. Testing Review

### 8.1 Existing Tests (`backend/tests/`, executed with `node --test tests/*.test.js`)
All **13 tests** in 4 files are **Unit Tests** (pure logic, no database or Redis connection):
1. `tests/ledger.test.js` (3 tests — **PASSED**): `validateBalancedJournalLines` accepts balanced INR journal, rejects unbalanced journal (`LEDGER_IMBALANCE`), rejects currency mismatch (`LEDGER_CURRENCY_MISMATCH`).
2. `tests/paymentEngine.test.js` (2 tests — **PASSED**): `assertValidOrderTransition` and `assertValidAttemptTransition` allow valid paths and reject `paid -> failed` / `succeeded -> failed`.
3. `tests/idempotency.test.js` (3 tests — **PASSED**): `evaluateIdempotencyRecord` returns `proceed`, `replay`, and `reject_mismatch`.
4. `tests/settlementsAndRecon.test.js` (5 tests — **PASSED**): `computeSettlementTotals`, `computeRemainingRefundable`, `classifyReconciliationDiscrepancy`, `evaluateDeterministicRiskRules`, `signWebhookPayload`.

### 8.2 Unimplemented / Unverified Test Levels
- **Integration Tests (PostgreSQL / Redis / BullMQ):** **NOT IMPLEMENTED / NOT VERIFIED** (PostgreSQL and Redis are not installed on this machine).
- **API Tests (Supertest):** **NOT IMPLEMENTED**.
- **End-to-End, Concurrency, Fault-Injection, Security, and Load Tests:** **NOT IMPLEMENTED**.
- **Frontend Build (`cd frontend; npm run build`):** **PASSED** (`vite build` produced `dist/assets/index-Ciao2Mfz.js` with 0 errors).

---

## 9. Engineering Gaps vs SRS v1.1 & HLD

| Area | SRS / HLD Requirement | Current Status / Gap |
| :--- | :--- | :--- |
| **Scheduled Reporting & Spike Alerts** | FR-REP-02, FR-REP-03 | **NOT IMPLEMENTED** (only on-demand `/reports/summary` exists). |
| **Scheduled Recon & Settlement Cron** | SRS 10.2, 10.4 | **NOT IMPLEMENTED** (on-demand API only; no BullMQ cron schedule). |
| **Refund & Duplicate Reconciliation** | FR-REC-01, FR-REC-03 | **PARTIAL** — `reconciliation.service.js` only reconciles `payment` records, not `refund` records or `duplicate_record`. |
| **Negative Net Settlement Handling** | SRS 5.9, 6.5 | **BUG/GAP** — `settlements.service.js` skips ledger posting if `netMinor <= 0` but still marks batch `paid_simulated`. |
| **Outbox Crash Safety** | SRS 9.3, FR-PAY-09 | **RACE/GAP** — `outboxPublisher.js` marks `published` before `webhookQueue.add()` completes. |
| **Recovery Worker Locking** | SRS 9.3, NFR-REL-02 | **GAP** — `recoveryWorker.js` lacks `FOR UPDATE SKIP LOCKED` on initial attempt query. |
| **API Key Scoped Permissions** | FR-KEY-01..05, FR-REF-01 | **GAP** — API keys bypass `requireMerchantScope` role restrictions. |
| **Integration / Concurrency / Fault Tests** | SRS 15.1, 15.2 | **NOT IMPLEMENTED** — Only 13 pure unit tests exist. |

---

## 10. Important Source Files (Verbatim)

### 10.1 `backend/src/modules/payments/paymentEngine.js`
```javascript
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { postPaymentJournal } from '../ledger/ledger.service.js';
import { insertOutboxEvent } from '../outbox/outbox.service.js';

const ORDER_TRANSITIONS = {
  created: ['checkout_open', 'processing', 'paid', 'failed', 'cancelled', 'expired'],
  checkout_open: ['processing', 'paid', 'failed', 'cancelled', 'expired'],
  processing: ['paid', 'failed', 'checkout_open'],
  paid: [],
  failed: ['checkout_open', 'processing'],
  cancelled: [],
  expired: [],
};

const ATTEMPT_TRANSITIONS = {
  created: ['submitted', 'pending', 'succeeded', 'failed', 'unknown', 'cancelled'],
  submitted: ['pending', 'succeeded', 'failed', 'unknown', 'cancelled'],
  pending: ['succeeded', 'failed', 'unknown', 'cancelled'],
  unknown: ['succeeded', 'failed', 'pending'],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export function assertValidOrderTransition(fromStatus, toStatus) {
  const allowed = ORDER_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    throw new AppError(409, 'INVALID_ORDER_STATE', `Illegal order state transition: ${fromStatus} -> ${toStatus}`);
  }
}

export function assertValidAttemptTransition(fromStatus, toStatus) {
  const allowed = ATTEMPT_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    throw new AppError(409, 'INVALID_ATTEMPT_STATE', `Illegal payment attempt transition: ${fromStatus} -> ${toStatus}`);
  }
}

export async function recordProviderPaymentOutcome({
  attemptId,
  orderId,
  merchantId,
  amountMinor,
  currency,
  outcome,
  providerReference,
  failureCode = null,
  failureReason = null,
  metadata = {},
}) {
  return withTransaction(async (client) => {
    const { rows: attemptRows } = await client.query(
      'SELECT * FROM payment_attempts WHERE id = $1 FOR UPDATE',
      [attemptId]
    );
    if (attemptRows.length === 0) {
      throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Payment attempt not found.');
    }
    const attempt = attemptRows[0];

    const { rows: orderRows } = await client.query(
      'SELECT * FROM orders WHERE id = $1 FOR UPDATE',
      [orderId]
    );
    const order = orderRows[0];

    if (attempt.status === 'succeeded') {
      const { rows: txRows } = await client.query(
        'SELECT * FROM payment_transactions WHERE payment_attempt_id = $1',
        [attemptId]
      );
      return { attempt, order, transaction: txRows[0] || null, journal: null };
    }

    if (outcome === 'succeeded') {
      assertValidAttemptTransition(attempt.status, 'succeeded');
      if (order.status === 'paid') {
        throw new AppError(409, 'ORDER_ALREADY_PAID', 'Order has already been paid.');
      }
      assertValidOrderTransition(order.status, 'paid');

      const { rows: updatedAttempt } = await client.query(
        `UPDATE payment_attempts
         SET status = 'succeeded',
             provider_reference = COALESCE($1, provider_reference),
             failure_code = NULL,
             failure_reason = NULL,
             provider_metadata = provider_metadata || $2::jsonb,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [providerReference, JSON.stringify(metadata), attemptId]
      );

      const { rows: updatedOrder } = await client.query(
        `UPDATE orders SET status = 'paid', updated_at = NOW() WHERE id = $1 RETURNING *`,
        [orderId]
      );

      await client.query(
        `UPDATE checkout_sessions SET status = 'completed', updated_at = NOW()
         WHERE order_id = $1 AND status = 'open'`,
        [orderId]
      );

      const { rows: txRows } = await client.query(
        `INSERT INTO payment_transactions (order_id, merchant_id, payment_attempt_id, amount_minor, currency, status)
         VALUES ($1, $2, $3, $4, $5, 'succeeded')
         RETURNING *`,
        [orderId, merchantId, attemptId, amountMinor, currency]
      );
      const transaction = txRows[0];

      const journal = await postPaymentJournal(client, {
        merchantId,
        paymentTransactionId: transaction.id,
        amountMinor,
        currency,
      });

      await insertOutboxEvent(client, {
        merchantId,
        aggregateType: 'payment_transaction',
        aggregateId: transaction.id,
        eventType: 'payment.succeeded',
        payload: {
          payment_transaction_id: transaction.id,
          order_id: orderId,
          payment_attempt_id: attemptId,
          amount_minor: amountMinor,
          currency,
          simulated: true,
        },
      });

      return {
        attempt: updatedAttempt[0],
        order: updatedOrder[0],
        transaction,
        journal,
      };
    }

    if (outcome === 'pending' || outcome === 'unknown') {
      assertValidAttemptTransition(attempt.status, outcome);
      const nextRecoveryAt = new Date(Date.now() + 5000);
      const { rows: updatedAttempt } = await client.query(
        `UPDATE payment_attempts
         SET status = $1,
             provider_reference = COALESCE($2, provider_reference),
             failure_code = $3,
             failure_reason = $4,
             next_recovery_at = $5,
             provider_metadata = provider_metadata || $6::jsonb,
             updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [outcome, providerReference, failureCode, failureReason, nextRecoveryAt, JSON.stringify(metadata), attemptId]
      );

      if (order.status !== 'processing') {
        assertValidOrderTransition(order.status, 'processing');
        await client.query(`UPDATE orders SET status = 'processing', updated_at = NOW() WHERE id = $1`, [orderId]);
      }

      await insertOutboxEvent(client, {
        merchantId,
        aggregateType: 'payment_attempt',
        aggregateId: attemptId,
        eventType: outcome === 'pending' ? 'payment.pending' : 'payment.unknown',
        payload: {
          order_id: orderId,
          payment_attempt_id: attemptId,
          status: outcome,
          failure_code: failureCode,
          simulated: true,
        },
      });

      return { attempt: updatedAttempt[0], order, transaction: null, journal: null };
    }

    assertValidAttemptTransition(attempt.status, 'failed');
    const { rows: updatedAttempt } = await client.query(
      `UPDATE payment_attempts
       SET status = 'failed',
           provider_reference = COALESCE($1, provider_reference),
           failure_code = $2,
           failure_reason = $3,
           provider_metadata = provider_metadata || $4::jsonb,
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [providerReference, failureCode, failureReason, JSON.stringify(metadata), attemptId]
    );

    if (order.status === 'processing' || order.status === 'created' || order.status === 'checkout_open') {
      await client.query(`UPDATE orders SET status = 'failed', updated_at = NOW() WHERE id = $1`, [orderId]);
    }

    await insertOutboxEvent(client, {
      merchantId,
      aggregateType: 'payment_attempt',
      aggregateId: attemptId,
      eventType: 'payment.failed',
      payload: {
        order_id: orderId,
        payment_attempt_id: attemptId,
        failure_code: failureCode,
        failure_reason: failureReason,
        simulated: true,
      },
    });

    return { attempt: updatedAttempt[0], order, transaction: null, journal: null };
  });
}
```

### 10.2 `backend/src/modules/ledger/ledger.service.js`
```javascript
import { AppError } from '../../utils/errors.js';

const STANDARD_ACCOUNTS = [
  { code: 'CLEARING_ASSET', name: 'Simulated Provider Clearing Receivable', type: 'asset' },
  { code: 'MERCHANT_PAYABLE', name: 'Merchant Payable Balance', type: 'liability' },
  { code: 'SETTLEMENT_CLEARING', name: 'Simulated Settlement Payout Clearing', type: 'asset' },
  { code: 'PLATFORM_FEE_REVENUE', name: 'Platform Fee Revenue', type: 'revenue' },
];

export function validateBalancedJournalLines(lines, currency) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new AppError(500, 'LEDGER_INVALID_JOURNAL', 'A ledger journal must have at least two lines.');
  }

  let totalDebit = 0n;
  let totalCredit = 0n;

  for (const line of lines) {
    const debit = BigInt(line.debitMinor || 0);
    const credit = BigInt(line.creditMinor || 0);

    if (debit < 0n || credit < 0n) {
      throw new AppError(500, 'LEDGER_NEGATIVE_AMOUNT', 'Ledger amounts must be non-negative.');
    }
    if ((debit > 0n && credit > 0n) || (debit === 0n && credit === 0n)) {
      throw new AppError(500, 'LEDGER_INVALID_LINE', 'Each ledger entry must have either a positive debit or a positive credit.');
    }
    if (line.currency && line.currency !== currency) {
      throw new AppError(500, 'LEDGER_CURRENCY_MISMATCH', 'All lines in a journal must share the same currency.');
    }

    totalDebit += debit;
    totalCredit += credit;
  }

  if (totalDebit === 0n || totalDebit !== totalCredit) {
    throw new AppError(
      500,
      'LEDGER_IMBALANCE',
      `Unbalanced ledger journal detected: debits=${totalDebit.toString()} credits=${totalCredit.toString()}`
    );
  }

  return { totalDebit: Number(totalDebit), totalCredit: Number(totalCredit) };
}

export async function ensureMerchantAccounts(client, merchantId, currency = 'INR') {
  const accountMap = {};
  for (const acc of STANDARD_ACCOUNTS) {
    const existing = await client.query(
      `SELECT id FROM ledger_accounts
       WHERE merchant_id = $1 AND account_code = $2 AND currency = $3`,
      [merchantId, acc.code, currency]
    );
    if (existing.rows.length > 0) {
      accountMap[acc.code] = existing.rows[0].id;
    } else {
      const inserted = await client.query(
        `INSERT INTO ledger_accounts (merchant_id, account_code, account_name, account_type, currency)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [merchantId, acc.code, acc.name, acc.type, currency]
      );
      accountMap[acc.code] = inserted.rows[0].id;
    }
  }
  return accountMap;
}

export async function postJournal(client, {
  merchantId,
  sourceType,
  sourceId,
  journalType,
  description,
  currency = 'INR',
  lines,
}) {
  validateBalancedJournalLines(lines, currency);

  const { rows: journalRows } = await client.query(
    `INSERT INTO ledger_journals (merchant_id, source_type, source_id, journal_type, description, status)
     VALUES ($1, $2, $3, $4, $5, 'posted')
     RETURNING *`,
    [merchantId, sourceType, sourceId, journalType, description]
  );
  const journal = journalRows[0];

  for (const line of lines) {
    await client.query(
      `INSERT INTO ledger_entries (journal_id, account_id, debit_minor, credit_minor, currency)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        journal.id,
        line.accountId,
        Number(line.debitMinor || 0),
        Number(line.creditMinor || 0),
        currency,
      ]
    );
  }

  return journal;
}

export async function postPaymentJournal(client, { merchantId, paymentTransactionId, amountMinor, currency }) {
  const accounts = await ensureMerchantAccounts(client, merchantId, currency);
  return postJournal(client, {
    merchantId,
    sourceType: 'payment',
    sourceId: paymentTransactionId,
    journalType: 'payment_capture',
    description: `Simulated payment capture for transaction ${paymentTransactionId}`,
    currency,
    lines: [
      { accountId: accounts.CLEARING_ASSET, debitMinor: amountMinor, creditMinor: 0, currency },
      { accountId: accounts.MERCHANT_PAYABLE, debitMinor: 0, creditMinor: amountMinor, currency },
    ],
  });
}

export async function postRefundJournal(client, { merchantId, refundId, amountMinor, currency }) {
  const accounts = await ensureMerchantAccounts(client, merchantId, currency);
  return postJournal(client, {
    merchantId,
    sourceType: 'refund',
    sourceId: refundId,
    journalType: 'refund_compensation',
    description: `Compensating ledger entry for refund ${refundId}`,
    currency,
    lines: [
      { accountId: accounts.MERCHANT_PAYABLE, debitMinor: amountMinor, creditMinor: 0, currency },
      { accountId: accounts.CLEARING_ASSET, debitMinor: 0, creditMinor: amountMinor, currency },
    ],
  });
}

export async function postSettlementJournal(client, { merchantId, settlementBatchId, netMinor, currency }) {
  const accounts = await ensureMerchantAccounts(client, merchantId, currency);
  return postJournal(client, {
    merchantId,
    sourceType: 'settlement',
    sourceId: settlementBatchId,
    journalType: 'settlement_payout',
    description: `Simulated T+1 settlement payout for batch ${settlementBatchId}`,
    currency,
    lines: [
      { accountId: accounts.MERCHANT_PAYABLE, debitMinor: netMinor, creditMinor: 0, currency },
      { accountId: accounts.SETTLEMENT_CLEARING, debitMinor: 0, creditMinor: netMinor, currency },
    ],
  });
}
```

### 10.3 `backend/src/modules/refunds/refunds.routes.js`
```javascript
import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../utils/errors.js';
import { requireSessionOrApiKey, requireMerchantScope } from '../../middleware/auth.js';
import { executeIdempotent } from '../../middleware/idempotency.js';
import { getProviderAdapter } from '../provider/providerAdapter.js';
import { postRefundJournal } from '../ledger/ledger.service.js';
import { insertOutboxEvent } from '../outbox/outbox.service.js';
import { recordAudit } from '../audit/audit.service.js';

const router = express.Router();

const createRefundSchema = z.object({
  amount_minor: z.number().int().positive(),
  reason: z.string().trim().min(2).max(255),
  scenario: z.enum(['success', 'failed', 'pending']).default('success'),
});

export function computeRemainingRefundable(capturedMinor, alreadyRefundedMinor, inFlightMinor = 0) {
  return Math.max(0, Number(capturedMinor) - Number(alreadyRefundedMinor) - Number(inFlightMinor));
}

router.post(
  '/payments/:id/refunds',
  requireSessionOrApiKey,
  requireMerchantScope(['owner', 'finance_ops']),
  async (req, res, next) => {
    try {
      const body = createRefundSchema.parse(req.body);
      const paymentTransactionId = req.params.id;
      const idempotencyKey = req.headers['idempotency-key'];

      const result = await executeIdempotent({
        merchantId: req.merchantId,
        operationType: 'create_refund',
        key: typeof idempotencyKey === 'string' ? idempotencyKey : null,
        payload: { paymentTransactionId, ...body },
        fn: async () => {
          const prep = await withTransaction(async (client) => {
            const { rows: txRows } = await client.query(
              `SELECT * FROM payment_transactions WHERE id = $1 AND merchant_id = $2 FOR UPDATE`,
              [paymentTransactionId, req.merchantId]
            );
            if (txRows.length === 0) {
              throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment transaction not found.');
            }
            const txn = txRows[0];

            const { rows: inFlightRows } = await client.query(
              `SELECT COALESCE(SUM(amount_minor), 0) AS in_flight
               FROM refunds
               WHERE payment_transaction_id = $1 AND status IN ('requested', 'processing')`,
              [paymentTransactionId]
            );
            const remaining = computeRemainingRefundable(
              txn.amount_minor,
              txn.refunded_minor,
              inFlightRows[0].in_flight
            );

            if (body.amount_minor > remaining) {
              throw new AppError(
                422,
                'REFUND_EXCEEDS_REMAINING',
                `Requested refund (${body.amount_minor}) exceeds remaining refundable amount (${remaining}).`
              );
            }

            const { rows: refRows } = await client.query(
              `INSERT INTO refunds (payment_transaction_id, merchant_id, amount_minor, currency, status, idempotency_key, reason, actor_id)
               VALUES ($1, $2, $3, $4, 'processing', $5, $6, $7)
               RETURNING *`,
              [
                paymentTransactionId,
                req.merchantId,
                body.amount_minor,
                txn.currency,
                idempotencyKey || null,
                body.reason,
                req.user?.user_id || null,
              ]
            );

            return { txn, refund: refRows[0] };
          });

          const adapter = getProviderAdapter('simulator');
          const providerOutcome = await adapter.createRefund({
            merchantId: req.merchantId,
            orderId: prep.txn.order_id,
            amountMinor: body.amount_minor,
            currency: prep.txn.currency,
            scenario: body.scenario,
          });

          const finalized = await withTransaction(async (client) => {
            const { rows: txRows } = await client.query(
              'SELECT * FROM payment_transactions WHERE id = $1 FOR UPDATE',
              [paymentTransactionId]
            );
            const txn = txRows[0];

            if (providerOutcome.outcome === 'succeeded') {
              const newRefundedMinor = Number(txn.refunded_minor) + Number(body.amount_minor);
              const newTxnStatus = newRefundedMinor >= Number(txn.amount_minor) ? 'refunded' : 'partially_refunded';

              await client.query(
                `UPDATE payment_transactions SET refunded_minor = $1, status = $2, updated_at = NOW() WHERE id = $3`,
                [newRefundedMinor, newTxnStatus, paymentTransactionId]
              );

              const { rows: updatedRef } = await client.query(
                `UPDATE refunds
                 SET status = 'succeeded', provider_refund_ref = $1, updated_at = NOW()
                 WHERE id = $2
                 RETURNING *`,
                [providerOutcome.providerRefundRef, prep.refund.id]
              );

              const journal = await postRefundJournal(client, {
                merchantId: req.merchantId,
                refundId: prep.refund.id,
                amountMinor: body.amount_minor,
                currency: prep.txn.currency,
              });

              await insertOutboxEvent(client, {
                merchantId: req.merchantId,
                aggregateType: 'refund',
                aggregateId: prep.refund.id,
                eventType: 'refund.succeeded',
                payload: {
                  refund_id: prep.refund.id,
                  payment_transaction_id: paymentTransactionId,
                  amount_minor: body.amount_minor,
                  currency: prep.txn.currency,
                  simulated: true,
                },
              });

              await recordAudit(client, {
                actorId: req.user?.user_id || null,
                actorType: req.authType === 'api_key' ? 'api_key' : 'user',
                merchantId: req.merchantId,
                action: 'refund.succeeded',
                targetType: 'refund',
                targetId: prep.refund.id,
                reason: body.reason,
                metadata: { amount_minor: body.amount_minor },
                requestId: req.requestId,
              });

              return { refund: updatedRef[0], journal };
            }

            const finalStatus = providerOutcome.outcome === 'processing' ? 'processing' : 'failed';
            const { rows: updatedRef } = await client.query(
              `UPDATE refunds
               SET status = $1, provider_refund_ref = $2, failure_reason = $3, updated_at = NOW()
               WHERE id = $4
               RETURNING *`,
              [finalStatus, providerOutcome.providerRefundRef, providerOutcome.failureReason, prep.refund.id]
            );

            await insertOutboxEvent(client, {
              merchantId: req.merchantId,
              aggregateType: 'refund',
              aggregateId: prep.refund.id,
              eventType: finalStatus === 'failed' ? 'refund.failed' : 'refund.processing',
              payload: {
                refund_id: prep.refund.id,
                payment_transaction_id: paymentTransactionId,
                amount_minor: body.amount_minor,
                simulated: true,
              },
            });

            return { refund: updatedRef[0], journal: null };
          });

          return {
            status: finalized.refund.status === 'failed' ? 402 : 201,
            body: { refund: finalized.refund, simulated_mode: true },
          };
        },
      });

      res.status(result.status).json(result.body);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/refunds', requireSessionOrApiKey, requireMerchantScope(), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.*, o.merchant_order_ref
       FROM refunds r
       JOIN payment_transactions pt ON pt.id = r.payment_transaction_id
       JOIN orders o ON o.id = pt.order_id
       WHERE r.merchant_id = $1
       ORDER BY r.created_at DESC
       LIMIT 50`,
      [req.merchantId]
    );
    res.json({ refunds: rows, simulated_mode: true });
  } catch (err) {
    next(err);
  }
});

router.get('/refunds/:id', requireSessionOrApiKey, requireMerchantScope(), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM refunds WHERE id = $1 AND merchant_id = $2',
      [req.params.id, req.merchantId]
    );
    if (rows.length === 0) throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found.');
    res.json({ refund: rows[0], simulated_mode: true });
  } catch (err) {
    next(err);
  }
});

export default router;
```

### 10.4 `backend/src/modules/settlements/settlements.service.js`
```javascript
import crypto from 'node:crypto';
import { withTransaction } from '../../db/pool.js';
import { postSettlementJournal } from '../ledger/ledger.service.js';
import { insertOutboxEvent } from '../outbox/outbox.service.js';

export function computeSettlementTotals({ payments = [], refunds = [], feeBps = 0 }) {
  const grossMinor = payments.reduce((sum, p) => sum + Number(p.amount_minor), 0);
  const refundsMinor = refunds.reduce((sum, r) => sum + Number(r.amount_minor), 0);
  const feesMinor = Math.round((grossMinor * Number(feeBps || 0)) / 10000);
  const adjustmentsMinor = 0;
  const netMinor = grossMinor - refundsMinor - feesMinor + adjustmentsMinor;

  return { grossMinor, refundsMinor, feesMinor, adjustmentsMinor, netMinor };
}

export async function runSettlementForMerchant({ merchantId, periodStart, periodEnd, scenario = 'paid_simulated' }) {
  return withTransaction(async (client) => {
    const { rows: mRows } = await client.query(
      'SELECT id, settlement_cycle, fee_bps, default_currency FROM merchants WHERE id = $1 FOR UPDATE',
      [merchantId]
    );
    if (mRows.length === 0) return null;
    const merchant = mRows[0];

    const { rows: eligiblePayments } = await client.query(
      `SELECT pt.*
       FROM payment_transactions pt
       WHERE pt.merchant_id = $1
         AND pt.succeeded_at >= $2
         AND pt.succeeded_at <= $3
         AND NOT EXISTS (
           SELECT 1 FROM settlement_items si
           WHERE si.source_type = 'payment_transaction' AND si.source_id = pt.id AND si.is_active = TRUE
         )
       FOR UPDATE`,
      [merchantId, periodStart, periodEnd]
    );

    const { rows: eligibleRefunds } = await client.query(
      `SELECT r.*
       FROM refunds r
       WHERE r.merchant_id = $1
         AND r.status = 'succeeded'
         AND r.created_at >= $2
         AND r.created_at <= $3
         AND NOT EXISTS (
           SELECT 1 FROM settlement_items si
           WHERE si.source_type = 'refund' AND si.source_id = r.id AND si.is_active = TRUE
         )
       FOR UPDATE`,
      [merchantId, periodStart, periodEnd]
    );

    if (eligiblePayments.length === 0 && eligibleRefunds.length === 0) {
      return { created: false, reason: 'No eligible unsettled transactions or refunds in period.' };
    }

    const totals = computeSettlementTotals({
      payments: eligiblePayments,
      refunds: eligibleRefunds,
      feeBps: merchant.fee_bps,
    });

    const finalStatus =
      scenario === 'failed' ? 'failed' : scenario === 'delayed' ? 'under_review' : 'paid_simulated';

    const payoutRef = finalStatus === 'paid_simulated'
      ? `sim_set_${crypto.randomBytes(6).toString('hex')}`
      : null;

    const { rows: batchRows } = await client.query(
      `INSERT INTO settlement_batches (
         merchant_id, period_start, period_end, settlement_cycle, status,
         gross_minor, refunds_minor, fees_minor, adjustments_minor, net_minor,
         currency, rule_version, provider_payout_ref
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'v1.0', $12)
       RETURNING *`,
      [
        merchantId, periodStart, periodEnd, merchant.settlement_cycle, finalStatus,
        totals.grossMinor, totals.refundsMinor, totals.feesMinor, totals.adjustmentsMinor,
        totals.netMinor, merchant.default_currency, payoutRef,
      ]
    );
    const batch = batchRows[0];
    const isActive = finalStatus !== 'failed' && finalStatus !== 'cancelled';

    for (const p of eligiblePayments) {
      await client.query(
        `INSERT INTO settlement_items (settlement_batch_id, merchant_id, source_type, source_id, amount_minor, item_type, is_active)
         VALUES ($1, $2, 'payment_transaction', $3, $4, 'credit', $5)`,
        [batch.id, merchantId, p.id, p.amount_minor, isActive]
      );
    }

    for (const r of eligibleRefunds) {
      await client.query(
        `INSERT INTO settlement_items (settlement_batch_id, merchant_id, source_type, source_id, amount_minor, item_type, is_active)
         VALUES ($1, $2, 'refund', $3, $4, 'debit', $5)`,
        [batch.id, merchantId, r.id, -Math.abs(Number(r.amount_minor)), isActive]
      );
    }

    if (finalStatus === 'paid_simulated' && totals.netMinor > 0) {
      await postSettlementJournal(client, {
        merchantId,
        settlementBatchId: batch.id,
        netMinor: totals.netMinor,
        currency: merchant.default_currency,
      });
    }

    await insertOutboxEvent(client, {
      merchantId,
      aggregateType: 'settlement_batch',
      aggregateId: batch.id,
      eventType: `settlement.${finalStatus}`,
      payload: {
        settlement_batch_id: batch.id,
        gross_minor: totals.grossMinor,
        refunds_minor: totals.refundsMinor,
        fees_minor: totals.feesMinor,
        net_minor: totals.netMinor,
        currency: merchant.default_currency,
        simulated: true,
      },
    });

    return { created: true, batch };
  });
}
```

### 10.5 `backend/src/middleware/idempotency.js`
```javascript
import { withTransaction } from '../db/pool.js';
import { AppError } from '../utils/errors.js';
import { hashRequestPayload } from '../utils/crypto.js';

export function evaluateIdempotencyRecord(existing, incomingHash) {
  if (!existing) return { action: 'proceed' };
  if (existing.request_hash !== incomingHash) {
    return { action: 'reject_mismatch' };
  }
  if (existing.status === 'in_progress') {
    return { action: 'reject_in_progress' };
  }
  return {
    action: 'replay',
    status: existing.response_status,
    body: existing.response_snapshot,
  };
}

export async function executeIdempotent({ merchantId, operationType, key, payload, fn }) {
  if (!key) {
    return fn();
  }

  const requestHash = hashRequestPayload(payload);

  const precheck = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT id, request_hash, response_status, response_snapshot, status
       FROM idempotency_records
       WHERE merchant_id = $1 AND operation_type = $2 AND key = $3
       FOR UPDATE`,
      [merchantId, operationType, key]
    );

    const decision = evaluateIdempotencyRecord(rows[0], requestHash);
    if (decision.action === 'reject_mismatch') {
      throw new AppError(
        422,
        'IDEMPOTENCY_KEY_REUSED',
        'The idempotency key was already used with a different request payload.'
      );
    }
    if (decision.action === 'reject_in_progress') {
      throw new AppError(
        409,
        'IDEMPOTENCY_IN_PROGRESS',
        'A request with this idempotency key is currently in progress.'
      );
    }
    if (decision.action === 'replay') {
      return { replay: true, status: decision.status, body: decision.body };
    }

    await client.query(
      `INSERT INTO idempotency_records (merchant_id, operation_type, key, request_hash, status)
       VALUES ($1, $2, $3, $4, 'in_progress')`,
      [merchantId, operationType, key, requestHash]
    );

    return { replay: false };
  });

  if (precheck.replay) {
    return { status: precheck.status, body: precheck.body, replayed: true };
  }

  try {
    const result = await fn();
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE idempotency_records
         SET status = 'completed', response_status = $1, response_snapshot = $2
         WHERE merchant_id = $3 AND operation_type = $4 AND key = $5`,
        [result.status, JSON.stringify(result.body), merchantId, operationType, key]
      );
    });
    return { ...result, replayed: false };
  } catch (err) {
    await withTransaction(async (client) => {
      await client.query(
        `DELETE FROM idempotency_records
         WHERE merchant_id = $1 AND operation_type = $2 AND key = $3 AND status = 'in_progress'`,
        [merchantId, operationType, key]
      );
    }).catch(() => {});
    throw err;
  }
}
```

### 10.6 `backend/src/middleware/auth.js`
```javascript
import { pool } from '../db/pool.js';
import { AppError } from '../utils/errors.js';
import { hashApiKey, sha256 } from '../utils/crypto.js';

async function authenticateSession(req) {
  const authHeader = req.headers.authorization;
  let rawToken = null;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const candidate = authHeader.slice(7).trim();
    if (!candidate.startsWith('pnx_test_')) {
      rawToken = candidate;
    }
  }
  if (!rawToken && req.cookies?.paynexa_session) {
    rawToken = req.cookies.paynexa_session;
  }
  if (!rawToken) return null;

  const tokenHash = sha256(rawToken);
  const { rows } = await pool.query(
    `SELECT s.id AS session_id, s.active_merchant_id, u.id AS user_id, u.email, u.name, u.platform_role, u.status
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()`,
    [tokenHash]
  );

  if (rows.length === 0) return null;
  const user = rows[0];
  if (user.status !== 'active') {
    throw new AppError(403, 'USER_SUSPENDED', 'User account is not active.');
  }
  return user;
}

async function authenticateApiKey(req) {
  let fullKey = req.headers['x-api-key'];
  if (!fullKey && typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer pnx_test_')) {
    fullKey = req.headers.authorization.slice(7).trim();
  }
  if (!fullKey || typeof fullKey !== 'string') return null;

  const [prefix] = fullKey.split('.');
  if (!prefix) {
    throw new AppError(401, 'INVALID_API_KEY', 'Malformed API key.');
  }

  const secretHash = hashApiKey(fullKey);
  const { rows } = await pool.query(
    `SELECT k.id AS api_key_id, k.merchant_id, k.mode, k.status AS key_status, k.expires_at,
            m.status AS merchant_status, m.business_name, m.default_currency, m.settlement_cycle, m.fee_bps
     FROM api_keys k
     JOIN merchants m ON m.id = k.merchant_id
     WHERE k.key_prefix = $1 AND k.secret_hash = $2`,
    [prefix, secretHash]
  );

  if (rows.length === 0) {
    throw new AppError(401, 'INVALID_API_KEY', 'Invalid API key.');
  }

  const record = rows[0];
  if (record.key_status !== 'active' || (record.expires_at && new Date(record.expires_at) < new Date())) {
    throw new AppError(401, 'API_KEY_REVOKED', 'API key has been revoked or expired.');
  }
  if (record.merchant_status === 'suspended' || record.merchant_status === 'closed') {
    throw new AppError(403, 'MERCHANT_SUSPENDED', 'Merchant account is suspended or closed.');
  }

  pool.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [record.api_key_id]).catch(() => {});
  return record;
}

export async function requireSession(req, _res, next) {
  try {
    const user = await authenticateSession(req);
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.');
    req.user = user;
    req.authType = 'session';
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireApiKey(req, _res, next) {
  try {
    const apiKey = await authenticateApiKey(req);
    if (!apiKey) throw new AppError(401, 'API_KEY_REQUIRED', 'Valid merchant API key is required.');
    req.apiKey = apiKey;
    req.merchantId = apiKey.merchant_id;
    req.authType = 'api_key';
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireSessionOrApiKey(req, _res, next) {
  try {
    const apiKey = await authenticateApiKey(req);
    if (apiKey) {
      req.apiKey = apiKey;
      req.merchantId = apiKey.merchant_id;
      req.authType = 'api_key';
      return next();
    }
    const user = await authenticateSession(req);
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Session or API key authentication required.');
    req.user = user;
    req.authType = 'session';
    next();
  } catch (err) {
    next(err);
  }
}

export function requireMerchantScope(allowedRoles = ['owner', 'developer', 'finance_ops']) {
  return async (req, _res, next) => {
    try {
      if (req.authType === 'api_key') {
        return next();
      }
      const requestedMerchantId = req.headers['x-merchant-id'] || req.user.active_merchant_id;
      if (!requestedMerchantId) {
        throw new AppError(400, 'MERCHANT_CONTEXT_REQUIRED', 'No active merchant selected.');
      }
      const { rows } = await pool.query(
        `SELECT mm.role, mm.status AS member_status, m.status AS merchant_status, m.business_name
         FROM merchant_members mm
         JOIN merchants m ON m.id = mm.merchant_id
         WHERE mm.merchant_id = $1 AND mm.user_id = $2 AND mm.status = 'active'`,
        [requestedMerchantId, req.user.user_id]
      );
      if (rows.length === 0) {
        throw new AppError(403, 'MERCHANT_ACCESS_DENIED', 'You do not have access to this merchant.');
      }
      const membership = rows[0];
      if (!allowedRoles.includes(membership.role)) {
        throw new AppError(403, 'INSUFFICIENT_ROLE', `Requires one of roles: ${allowedRoles.join(', ')}`);
      }
      req.merchantId = requestedMerchantId;
      req.merchantRole = membership.role;
      req.merchantStatus = membership.merchant_status;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePlatformRole(allowedRoles = ['admin', 'ops']) {
  return (req, _res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.platform_role)) {
      return next(new AppError(403, 'ADMIN_ACCESS_REQUIRED', 'Platform admin or operations permission required.'));
    }
    next();
  };
}
```

### 10.7 `backend/src/workers/recoveryWorker.js`
```javascript
import { pool } from '../db/pool.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { getProviderAdapter } from '../modules/provider/providerAdapter.js';
import { recordProviderPaymentOutcome } from '../modules/payments/paymentEngine.js';

export async function runPaymentRecoveryCycle() {
  const { rows: attempts } = await pool.query(
    `SELECT pa.*, o.amount_minor, o.currency
     FROM payment_attempts pa
     JOIN orders o ON o.id = pa.order_id
     WHERE pa.status IN ('pending', 'unknown')
       AND pa.next_recovery_at <= NOW()
     ORDER BY pa.next_recovery_at ASC
     LIMIT 20`
  );

  if (attempts.length === 0) return 0;

  let processed = 0;
  for (const att of attempts) {
    const adapter = getProviderAdapter(att.provider || 'simulator');
    const inquiry = await adapter.getPaymentStatus({ providerReference: att.provider_reference });

    if (inquiry.outcome === 'succeeded') {
      await recordProviderPaymentOutcome({
        attemptId: att.id,
        orderId: att.order_id,
        merchantId: att.merchant_id,
        amountMinor: Number(att.amount_minor),
        currency: att.currency,
        outcome: 'succeeded',
        providerReference: att.provider_reference,
        metadata: { recovered_by: 'smart_payment_recovery', inquiry_attempt: att.recovery_attempts + 1 },
      });
      logger.info('worker.recovery', 'Recovered pending/unknown payment via status inquiry', {
        attempt_id: att.id,
        order_id: att.order_id,
      });
      processed += 1;
      continue;
    }

    const nextCount = Number(att.recovery_attempts) + 1;
    if (nextCount >= env.recoveryMaxAttempts || inquiry.outcome === 'failed') {
      await recordProviderPaymentOutcome({
        attemptId: att.id,
        orderId: att.order_id,
        merchantId: att.merchant_id,
        amountMinor: Number(att.amount_minor),
        currency: att.currency,
        outcome: 'failed',
        providerReference: att.provider_reference,
        failureCode: inquiry.failureCode || 'RECOVERY_EXHAUSTED',
        failureReason: inquiry.failureReason || 'Max recovery status inquiries exhausted.',
        metadata: { recovered_by: 'smart_payment_recovery', inquiry_attempts: nextCount },
      });
      processed += 1;
    } else {
      const delayMs = Math.min(60000, 2000 * Math.pow(2, nextCount)) + Math.floor(Math.random() * 500);
      await pool.query(
        `UPDATE payment_attempts
         SET recovery_attempts = $1, next_recovery_at = $2, updated_at = NOW()
         WHERE id = $3`,
        [nextCount, new Date(Date.now() + delayMs), att.id]
      );
    }
  }

  return processed;
}
```

### 10.8 `backend/src/workers/outboxPublisher.js`
```javascript
import { withTransaction } from '../db/pool.js';
import { logger } from '../utils/logger.js';
import { webhookQueue, riskQueue } from './queues.js';

export async function pollAndPublishOutbox() {
  const claimed = await withTransaction(async (client) => {
    const { rows: events } = await client.query(
      `SELECT * FROM outbox_events
       WHERE status = 'pending'
       ORDER BY created_at ASC
       LIMIT 25
       FOR UPDATE SKIP LOCKED`
    );
    if (events.length === 0) return [];

    const deliveryJobs = [];
    const riskJobs = [];

    for (const ev of events) {
      const envelope = {
        event_id: ev.id,
        event_type: ev.event_type,
        api_version: 'v1',
        created_at: new Date(ev.created_at).toISOString(),
        merchant_id: ev.merchant_id,
        simulated: true,
        data: ev.payload,
      };

      const { rows: whEventRows } = await client.query(
        `INSERT INTO webhook_events (id, merchant_id, event_type, aggregate_type, aggregate_id, payload)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [ev.id, ev.merchant_id, ev.event_type, ev.aggregate_type, ev.aggregate_id, JSON.stringify(envelope)]
      );

      if (whEventRows.length > 0) {
        const { rows: endpoints } = await client.query(
          `SELECT id, subscribed_events FROM webhook_endpoints
           WHERE merchant_id = $1 AND enabled = TRUE`,
          [ev.merchant_id]
        );

        for (const ep of endpoints) {
          const subs = Array.isArray(ep.subscribed_events) ? ep.subscribed_events : ['*'];
          if (subs.includes('*') || subs.includes(ev.event_type)) {
            const { rows: delRows } = await client.query(
              `INSERT INTO webhook_deliveries (event_id, endpoint_id, merchant_id, status)
               VALUES ($1, $2, $3, 'pending')
               ON CONFLICT (event_id, endpoint_id) DO NOTHING
               RETURNING id`,
              [ev.id, ep.id, ev.merchant_id]
            );
            if (delRows.length > 0) {
              deliveryJobs.push({ deliveryId: delRows[0].id });
            }
          }
        }
      }

      if (ev.event_type === 'payment.succeeded' || ev.event_type === 'payment.failed') {
        riskJobs.push({
          merchantId: ev.merchant_id,
          transactionId: ev.payload?.payment_transaction_id || null,
          paymentAttemptId: ev.payload?.payment_attempt_id || null,
          amountMinor: ev.payload?.amount_minor || 0,
        });
      }

      await client.query(
        `UPDATE outbox_events SET status = 'published', published_at = NOW() WHERE id = $1`,
        [ev.id]
      );
    }

    return { deliveryJobs, riskJobs };
  });

  if (!claimed || (!claimed.deliveryJobs?.length && !claimed.riskJobs?.length)) {
    return 0;
  }

  for (const job of claimed.deliveryJobs) {
    await webhookQueue.add('deliver-webhook', job, {
      jobId: `wh_${job.deliveryId}`,
      removeOnComplete: 200,
      removeOnFail: 200,
    });
  }

  for (const rJob of claimed.riskJobs) {
    await riskQueue.add('evaluate-risk', rJob, {
      removeOnComplete: 200,
      removeOnFail: 200,
    });
  }

  logger.info('worker.outbox', 'Published outbox batch', {
    webhooks_enqueued: claimed.deliveryJobs.length,
    risk_jobs_enqueued: claimed.riskJobs.length,
  });

  return claimed.deliveryJobs.length + claimed.riskJobs.length;
}
```

### 10.9 `backend/src/modules/reconciliation/reconciliation.service.js`
```javascript
import { withTransaction } from '../../db/pool.js';

export function classifyReconciliationDiscrepancy({ providerRecord, paynexaTxn, journal }) {
  if (providerRecord && !paynexaTxn) {
    return {
      exception_type: 'missing_provider_record',
      severity: 'high',
      detail: 'Provider record exists without matching PayNexa payment transaction.',
    };
  }
  if (paynexaTxn && !providerRecord) {
    return {
      exception_type: 'missing_provider_record',
      severity: 'high',
      detail: 'PayNexa payment transaction has no matching simulated provider record.',
    };
  }
  if (paynexaTxn && !journal) {
    return {
      exception_type: 'missing_ledger_entry',
      severity: 'critical',
      detail: 'PayNexa payment transaction is missing a posted double-entry ledger journal.',
    };
  }
  if (providerRecord && paynexaTxn && Number(providerRecord.amount_minor) !== Number(paynexaTxn.amount_minor)) {
    return {
      exception_type: 'amount_mismatch',
      severity: 'critical',
      detail: `Amount mismatch: provider=${providerRecord.amount_minor} vs paynexa=${paynexaTxn.amount_minor}`,
    };
  }
  if (providerRecord && paynexaTxn && providerRecord.status === 'failed' && paynexaTxn.status === 'succeeded') {
    return {
      exception_type: 'status_mismatch',
      severity: 'high',
      detail: 'Provider status is failed while PayNexa transaction is succeeded.',
    };
  }
  return null;
}

export async function executeReconciliationRun({ merchantId = null, periodStart, periodEnd }) {
  return withTransaction(async (client) => {
    const { rows: runRows } = await client.query(
      `INSERT INTO reconciliation_runs (merchant_id, period_start, period_end, status)
       VALUES ($1, $2, $3, 'running')
       RETURNING *`,
      [merchantId, periodStart, periodEnd]
    );
    const run = runRows[0];

    const merchantFilter = merchantId ? 'AND pt.merchant_id = $3' : '';
    const params = merchantId ? [periodStart, periodEnd, merchantId] : [periodStart, periodEnd];

    const { rows: txns } = await client.query(
      `SELECT pt.*, pa.provider_reference
       FROM payment_transactions pt
       JOIN payment_attempts pa ON pa.id = pt.payment_attempt_id
       WHERE pt.succeeded_at >= $1 AND pt.succeeded_at <= $2 ${merchantFilter}`,
      params
    );

    const { rows: providerRecords } = await client.query(
      `SELECT * FROM simulator_provider_records
       WHERE record_type = 'payment' AND created_at >= $1 AND created_at <= $2
       ${merchantId ? 'AND merchant_id = $3' : ''}`,
      params
    );

    const { rows: journals } = await client.query(
      `SELECT * FROM ledger_journals
       WHERE source_type = 'payment' AND status = 'posted' AND posted_at >= $1 AND posted_at <= $2
       ${merchantId ? 'AND merchant_id = $3' : ''}`,
      params
    );

    const providerByRef = new Map();
    for (const pr of providerRecords) {
      providerByRef.set(pr.provider_reference, pr);
    }

    const journalBySourceId = new Map();
    for (const j of journals) {
      journalBySourceId.set(j.source_id, j);
    }

    let matchedCount = 0;
    let exceptionCount = 0;
    const seenProviderRefs = new Set();

    for (const txn of txns) {
      const pr = txn.provider_reference ? providerByRef.get(txn.provider_reference) : null;
      if (txn.provider_reference) seenProviderRefs.add(txn.provider_reference);
      const journal = journalBySourceId.get(txn.id) || null;

      const discrepancy = classifyReconciliationDiscrepancy({
        providerRecord: pr,
        paynexaTxn: txn,
        journal,
      });

      if (discrepancy) {
        exceptionCount += 1;
        await client.query(
          `INSERT INTO reconciliation_exceptions (run_id, merchant_id, exception_type, severity, related_refs, status)
           VALUES ($1, $2, $3, $4, $5, 'open')`,
          [
            run.id,
            txn.merchant_id,
            discrepancy.exception_type,
            discrepancy.severity,
            JSON.stringify({
              payment_transaction_id: txn.id,
              order_id: txn.order_id,
              provider_reference: txn.provider_reference,
              detail: discrepancy.detail,
            }),
          ]
        );
      } else {
        matchedCount += 1;
      }
    }

    for (const pr of providerRecords) {
      if (pr.status === 'succeeded' && !seenProviderRefs.has(pr.provider_reference)) {
        exceptionCount += 1;
        await client.query(
          `INSERT INTO reconciliation_exceptions (run_id, merchant_id, exception_type, severity, related_refs, status)
           VALUES ($1, $2, 'missing_provider_record', 'high', $3, 'open')`,
          [
            run.id,
            pr.merchant_id,
            JSON.stringify({
              provider_reference: pr.provider_reference,
              order_id: pr.order_id,
              amount_minor: Number(pr.amount_minor),
              detail: 'Orphan simulated provider record has no matching PayNexa payment transaction.',
            }),
          ]
        );
      }
    }

    const { rows: completedRows } = await client.query(
      `UPDATE reconciliation_runs
       SET status = 'completed', matched_count = $1, exception_count = $2, completed_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [matchedCount, exceptionCount, run.id]
    );

    return completedRows[0];
  });
}
```
