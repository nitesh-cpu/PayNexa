# PayNexa — High-Level Design (HLD)

> **Baseline:** Derived from [PayNexa_SRS_v1.1.pdf](file:///c:/Users/Hp/Desktop/PayNexa/PayNexa_SRS_v1.1.pdf) (18 December 2026)  
> **Scope:** Release 1 — Simulated Payment Environment (INR only, no real money movement)  
> **Architecture Style:** Modular Monolith + Dedicated Event-Driven Worker Processes

---

## 1. Architectural Vision & Core Principles

PayNexa is a **merchant-focused payment gateway platform** with intelligent operational automation. Release 1 simulates payment-provider interactions (UPI, Card, Net Banking, Wallet) behind a strict **Provider Adapter** boundary while enforcing production-grade financial engineering invariants:

1. **PostgreSQL is the Single Source of Truth:** All financial state transitions, double-entry ledger journals, idempotency records, and outbox events live in PostgreSQL. Redis is strictly for queues, scheduling, and short-lived caching/optimization—never the financial ledger.
2. **Modular Monolith First:** Clear internal module boundaries within one deployable API codebase and separate Worker processes, avoiding premature microservices while preserving a clean extraction path.
3. **Deterministic Financial Correctness:** Payment state updates, double-entry ledger postings, and outbox event inserts commit **atomically** in a single DB transaction.
4. **Provider Isolation & Safe Timeouts:** Business logic never talks directly to the simulator. A provider timeout is treated as `unknown`/`pending`—never as a failure—requiring a status inquiry before any retry.
5. **Advisory-Only AI/ML:** Optional ML anomaly scoring and summaries cannot approve/decline payments, post ledger entries, issue refunds, or alter settlements. If ML is down, core flows continue unaffected.
6. **Explicit Simulation Labeling:** All UI screens, hosted checkout pages, API docs, reports, and exports visibly indicate simulated/test mode.

---

## 2. System Context & High-Level Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer (React + JS + Tailwind CSS)"]
        MC["Merchant Dashboard\n(Light Theme)"]
        HC["Hosted Checkout UI\n(Test-Mode Banner)"]
        AC["Admin / Ops Console\n(Dark Theme)"]
    end

    subgraph Edge["API & Gateway Layer (Node.js + Express.js)"]
        LB["Load Balancer / TLS Termination"]
        API["Express API Server\n(Auth, RBAC, Rate Limit, Idempotency, Validation)"]
    end

    subgraph Core["Modular Monolith — Domain Modules"]
        M_AUTH["Auth & Merchant\n(Users, Roles, API Keys)"]
        M_ORD["Orders & Checkout\nSessions"]
        M_PAY["Payment Engine\n& State Machine"]
        M_REF["Refunds\nModule"]
        M_LED["Double-Entry\nLedger"]
        M_SET["Settlement\nEngine"]
        M_REC["Reconciliation\n& Exceptions"]
        M_WEB["Webhook\nManagement"]
        M_RISK["Risk Rules &\nReports"]
        M_AUD["Audit Log\nModule"]
    end

    subgraph ProviderLayer["Provider Boundary"]
        PA["Provider Adapter Interface"]
        SIM["Deterministic Payment Simulator\n(UPI, Card, NetBanking, Wallet)"]
    end

    subgraph Data["Persistence & Messaging"]
        PG[("PostgreSQL\n(Financial Source of Truth +\nTransactional Outbox)")]
        RED[("Redis + BullMQ\n(Job Queues, Retries, Cache)")]
    end

    subgraph Workers["Dedicated Worker Processes"]
        W_OUT["Outbox Publisher\nWorker"]
        W_WEB["Webhook Delivery\nWorker (HMAC + Retry/DLQ)"]
        W_REC["Recovery &\nReconciliation Worker"]
        W_SET["Settlement &\nReporting Worker"]
    end

    subgraph OptionalAI["Optional & Isolated"]
        ML["Advisory ML Service\n(Anomaly Scoring / Summaries)"]
    end

    subgraph External["External Merchant Systems"]
        ME["Merchant HTTPS\nWebhook Endpoints"]
    end

    MC & HC & AC -->|HTTPS / JSON| LB --> API
    API --> M_AUTH & M_ORD & M_PAY & M_REF & M_LED & M_SET & M_REC & M_WEB & M_RISK & M_AUD
    M_PAY & M_REF --> PA --> SIM
    Core -->|ACID Transactions| PG
    W_OUT -->|Poll / Claim Outbox| PG
    W_OUT -->|Enqueue Jobs| RED
    RED -->|Consume Jobs| W_WEB & W_REC & W_SET
    W_WEB -->|HTTPS POST + HMAC| ME
    W_REC & W_SET -->|Read/Write State & Exceptions| PG
    W_REC -->|Status Inquiry| PA
    M_RISK -.->|Async / Optional Advisory| ML
```

---

## 3. Component & Module Breakdown

### 3.1 Frontend (React + JavaScript + Tailwind CSS)
Hybrid fintech operations console with strict separation of concerns and visible `TEST / SIMULATED` badges:
- **Merchant Dashboard (Light Theme):** Overview metrics, transaction search/detail timeline, full/partial refunds, ledger explorer, settlement batches, webhook center (endpoints, delivery logs, replay), risk alerts, developer API keys.
- **Hosted Checkout UI:** Displays merchant identity, order amount (formatted from integer minor units in INR), currency, test-mode banner, and simulated payment method/outcome selector (Success, Decline, Pending, Timeout, Provider Unavailable).
- **Admin / Operations Console (Dark Theme):** Merchant lookup/status management, simulator health & scenario controls, reconciliation exception queue, failed job/DLQ inspection, append-only audit logs.

### 3.2 Backend API (Node.js + Express.js — JavaScript)
- **API Conventions:** Versioned REST (`/api/v1`), JSON payloads, ISO 8601 UTC timestamps, integer minor units (`amount_minor` in paise), structured errors (`code`, `message`, `request_id`), correlation IDs on every request.
- **Middleware Pipeline:**
  1. `requestId / correlationId` injection & structured logging (redacting secrets/PAN/CVV).
  2. Authentication: Session cookies (`HttpOnly`, `Secure`, `SameSite`, CSRF-protected) for Dashboard/Admin; `API Key` (`key_prefix` + hashed secret) for Merchant APIs; `Checkout Token` for Hosted Checkout.
  3. **Merchant Scoping & RBAC:** Merchant identity is derived strictly from the validated API key or user's active merchant membership—never trusted from request body.
  4. Rate Limiting & Input Validation/Normalization.
  5. Idempotency Middleware (for `POST` orders, payments, refunds).

### 3.3 Domain Modules (Modular Monolith)
| Module | Core Responsibilities |
| :--- | :--- |
| **Auth & Merchant** | User registration/login, password hashing, RBAC (`Owner`, `Developer`, `Finance/Ops`, `Admin`, `Ops`), merchant lifecycle (`pending`, `active`, `suspended`, `closed`), API key generation/rotation/revocation. |
| **Orders & Checkout** | Order creation (`amount_minor > 0`), unique order & checkout session generation, expiry enforcement, preventing over-capture beyond order amount. |
| **Payment Engine** | Creates `payment_attempt` before provider call, invokes `ProviderAdapter`, enforces state machine transitions, writes `payment_transaction` on success. |
| **Refunds** | Full/partial refund validation, row-level locking on `payment_transaction` to prevent concurrent over-refunding, independent refund lifecycle. |
| **Double-Entry Ledger** | Chart of accounts, balanced journals ($\sum \text{debits} = \sum \text{credits}$ in same currency), **append-only** `ledger_entries` (corrections via compensating journals only). |
| **Settlement Engine** | Reproducible batch calculation using fixed `rule_version` and cutoff windows; prevents a transaction from entering multiple active batches; tracks gross, fees, reserves, adjustments, net. |
| **Reconciliation** | Compares simulated provider records vs. `payment_transactions` vs. `ledger_journals`; classifies mismatches (`missing_provider`, `missing_ledger`, `amount_mismatch`, `status_mismatch`, `duplicate`) into an exception queue. |
| **Webhooks** | Endpoint registration, event generation, HMAC-SHA256 signing (raw body + timestamp), delivery attempt tracking, manual replay. |
| **Risk & Reporting** | Deterministic rules (velocity, repeated declines, amount thresholds), advisory alerts, merchant summaries, CSV exports (safe encoding). |
| **Audit** | Append-only `audit_logs` for all privileged actions, credential changes, simulator config changes, and manual exception resolutions. |

### 3.4 Provider Adapter & Deterministic Simulator
- **Adapter Contract:** Exposes `createPayment()`, `getPaymentStatus()`, `createRefund()`, `getRefundStatus()`. Normalizes provider responses into PayNexa domain outcomes while retaining raw diagnostic metadata in bounded `JSONB`.
- **Deterministic Simulator:** Supports UPI, Card, Net Banking, and Wallet test flows with configurable/selectable outcomes: `success`, `decline`, `pending`, `timeout`, `network_error`, `provider_downtime`.

---

## 4. Core Data Flows & Transaction Boundaries

### 4.1 Payment Initiation & Atomic Ledger Posting
**Critical Rule:** Never hold a PostgreSQL transaction open while calling the remote provider/simulator.

```mermaid
sequenceDiagram
    autonumber
    actor Payer
    participant API as Express API / Payment Engine
    participant DB as PostgreSQL
    participant PA as Provider Adapter (Simulator)
    participant Worker as Outbox & Webhook Workers

    Payer->>API: POST /api/v1/checkout/:token/pay (Idempotency-Key)
    API->>DB: Tx1: Validate session & order, lock/check idempotency,<br/>insert payment_attempt (status='created'/'submitted')
    DB-->>API: Tx1 Committed (attempt_id)

    Note over API,PA: No DB transaction open during external call
    API->>PA: createPayment(attempt_id, amount_minor, method)
    PA-->>API: Outcome (succeeded | declined | pending | timeout)

    alt Outcome == succeeded
        API->>DB: Tx2 (Atomic):<br/>1. Update attempt -> 'succeeded'<br/>2. Update order -> 'paid'<br/>3. Insert payment_transaction<br/>4. Insert balanced ledger_journal + ledger_entries<br/>5. Insert outbox_event ('payment.succeeded')
        DB-->>API: Tx2 Committed
    else Outcome == timeout / pending
        API->>DB: Tx2: Update attempt -> 'unknown' / 'pending'<br/>Insert outbox_event ('payment.pending')
        DB-->>API: Tx2 Committed (Enqueue Recovery Check)
    else Outcome == declined
        API->>DB: Tx2: Update attempt -> 'failed'<br/>Insert outbox_event ('payment.failed')
        DB-->>API: Tx2 Committed (No ledger entry)
    end

    API-->>Payer: Normalized Response (with request_id)

    Worker->>DB: Poll unpublished outbox_events
    Worker->>Worker: Enqueue BullMQ jobs (Webhook, Risk Check)
```

### 4.2 Idempotency & Concurrency Control
- **Idempotency (`idempotency_records`):** Keyed by `(merchant_id, operation_type, idempotency_key)`. Stores `request_hash` and `response_snapshot`.
  - Same key + same `request_hash` $\rightarrow$ returns stored `response_snapshot` without re-executing.
  - Same key + different `request_hash` $\rightarrow$ rejects with `409/422 IDEMPOTENCY_KEY_REUSED`.
- **Concurrent Refunds:** Acquires a row-level lock (`SELECT ... FOR UPDATE`) on `payment_transaction`, sums existing `succeeded` + `processing` refunds, verifies `requested_amount <= remaining_refundable_amount`, and inserts the refund record atomically.
- **Settlement Allocation:** Uses a unique constraint / allocation state on `settlement_items` (`source_type`, `source_id`) for active batches so a transaction can never be settled twice.

### 4.3 Transactional Outbox & Reliable Webhook Delivery
1. Domain state changes and `outbox_events` are committed in the **same PostgreSQL transaction**.
2. **Outbox Publisher Worker** polls/claims unpublished rows and pushes jobs into **Redis/BullMQ**.
3. **Webhook Worker** signs the raw JSON payload (`event_id`, `event_type`, `created_at`, `merchant_id`, `api_version`, `data`) with `HMAC-SHA256(secret, timestamp + "." + rawBody)` and delivers via HTTPS.
4. Failed deliveries retry with **exponential backoff + jitter** up to a bounded max-attempt limit, recording every attempt in `webhook_deliveries`.
5. Exhausted deliveries move to a **Dead-Letter Queue (DLQ) / terminal-failure state**, surfaced in both Merchant Webhook Center and Admin Ops Console for manual replay.

---

## 5. Intelligent Automation & AI/ML Boundaries

| Capability | Mechanism (Release 1) | Guardrails |
| :--- | :--- | :--- |
| **Smart Payment Recovery** | Scheduled worker picks `pending`/`unknown` attempts, calls `PA.getPaymentStatus()` **first** before any retry, applies bounded exponential backoff + jitter. | Never retries if provider reports `succeeded`; never blindly charges on timeout; all recovery steps logged in transaction timeline. |
| **Automated Reconciliation** | Scheduled/on-demand worker matches Provider Simulator logs $\leftrightarrow$ `payment_transactions` $\leftrightarrow$ `ledger_journals` by stable references. | Auto-closes exact matches; mismatches create `reconciliation_exceptions` with severity & evidence. Never silently mutates financial records. |
| **Risk Monitoring** | Deterministic rule engine (velocity, repeated declines, high-amount thresholds) creates reviewable `risk_alerts`. | Optional ML anomaly score is **advisory metadata only** (logged with `model_version`). Cannot block/approve payments or post ledger entries. |
| **Settlement Automation** | Scheduled worker calculates `settlement_batches` per cutoff window & `rule_version`, itemizing gross, refunds, fees, reserves, net. | Reproducible from persisted source records; transitions through `created` $\rightarrow$ `under_review` $\rightarrow$ `processing` $\rightarrow$ `paid_simulated`. |
| **Reports & Notifications** | Async worker generates daily/weekly summaries and spike alerts (failure spikes, webhook failures, recon exceptions). | Scoped strictly to authorized merchant; visibly stamped `SIMULATED / TEST DATA`. |

---

## 6. Database & Entity Architecture (PostgreSQL)

Core relational tables (all amounts in `BIGINT` minor units, timestamps in `TIMESTAMPTZ` UTC):
- **Identity & Access:** `users`, `merchants`, `merchant_members`, `api_keys`, `audit_logs`
- **Payments & Refunds:** `orders`, `checkout_sessions`, `payment_attempts`, `payment_transactions`, `refunds`, `idempotency_records`
- **Double-Entry Ledger:** `ledger_accounts`, `ledger_journals`, `ledger_entries` (append-only, `CHECK` constraints on debit/credit validity)
- **Settlement & Recon:** `settlement_batches`, `settlement_items`, `reconciliation_runs`, `reconciliation_exceptions`
- **Events & Automation:** `outbox_events`, `webhook_endpoints`, `webhook_events`, `webhook_deliveries`, `risk_alerts`

**Key Indexing & Pagination Strategy:**
- Composite indexes on `(merchant_id, created_at)`, `(merchant_id, status)`, `order_id`, `provider_reference`, and `webhook_deliveries(next_attempt_at)`.
- **Cursor-based pagination** for high-volume transaction, ledger, and webhook delivery histories.

---

## 7. Security, Reliability & Deployment Topology

### 7.1 Security Controls
- **Zero Sensitive Credential Storage:** Never collect or store raw PAN, CVV, UPI PIN, or banking passwords.
- **Secret Protection:** Passwords hashed (e.g., Argon2/bcrypt); API keys and webhook secrets hashed/encrypted at rest and revealed **only once** at creation.
- **Transport & App Security:** TLS for all non-local traffic, parameterized SQL queries, CSRF protection on cookie sessions, strict CORS, rate limiting, and secret-redacted structured logging.

### 7.2 Failure & Recovery Matrix
- **Worker Crash Mid-Job:** BullMQ retries idempotently; outbox ensures committed DB events are never lost.
- **DB Transaction Failure:** Full rollback; no outbox event is published.
- **Ledger Imbalance Detected:** Transaction aborts immediately, raises internal exception with diagnostic context.
- **ML Service Unavailable:** Bypassed gracefully; deterministic risk rules and core payment flows continue normally.

### 7.3 Deployment & Scalability
- **Local / Staging:** Docker Compose running `react-frontend`, `express-api`, `worker-processes`, `postgres`, and `redis`, with environment-based configuration (`.env.example` without secrets) and version-controlled DB migrations.
- **Scaling Path:**
  1. Scale `express-api` horizontally behind a load balancer.
  2. Scale `worker-processes` independently by BullMQ queue depth (webhooks vs. reconciliation vs. reports).
  3. Add PostgreSQL connection pooling and read replicas for heavy dashboard/reporting queries before ever considering service extraction.
