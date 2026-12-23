# PayNexa — Payment Gateway with Intelligent Automation

> **Simulated Payment Environment (SRS v1.1):** This initial release uses a deterministic payment simulator behind a strict Provider Adapter boundary. No real money is collected, moved, or settled.

## Architecture Overview
See [PayNexa_HLD.md](./PayNexa_HLD.md) for the complete High-Level Design.
- **Frontend (`frontend/`):** React + JavaScript + Tailwind CSS — Light Merchant Console (`MerchantLayout`), Hosted Checkout UI, Dark Admin/Ops Console (`AdminLayout`), and Dark Platform Developer Workspace.
- **Backend API (`backend/src/server.js`):** Node.js + Express.js — Modular Monolith with `HttpOnly` cookie sessions + double-submit CSRF protection, role-scoped API keys, PostgreSQL idempotency, double-entry ledger, refunds, settlements, reconciliation, risk rules + advisory ML, operational spike alerts, and OpenAPI docs (`/api/v1/docs`).
- **Workers (`backend/src/workers/index.js`):** BullMQ + Redis worker process — lease-based transactional outbox publisher, SSRF-hardened HMAC-SHA256 webhook delivery with exponential backoff & DLQ, `SKIP LOCKED` payment recovery, and UTC recurring job schedulers (`sched_daily_reconciliation`, `sched_t1_settlements`, `sched_daily_reports`, `sched_weekly_reports`, `sched_operational_alerts`).
- **Database (`backend/src/db/migrations/`):** PostgreSQL (`001_initial_schema.sql` through `004_reliability_and_alerts.sql`) — authoritative financial source of truth.

## Quick Start

1. **Configure Environment:**
   Copy `.env.example` to `.env` in the root folder and set your PostgreSQL (`DATABASE_URL`) and Redis (`REDIS_URL`) connection strings.

2. **Run Migrations & Seed Demo Data:**
   ```bash
   cd backend
   npm install
   npm run migrate
   npm run seed
   ```
   Seeded credentials:
   - **Admin Console:** `admin@paynexa.test` / `AdminPass123!`
   - **Merchant Owner:** `owner@acme.test` / `MerchantPass123!`

3. **Start API, Worker, and Frontend (3 terminals):**
   ```bash
   # Terminal 1 — Express API (OpenAPI docs at http://localhost:4000/api/v1/docs)
   cd backend && npm run dev

   # Terminal 2 — Background Workers (Outbox, Webhooks, Recovery, Schedulers, Alerts)
   cd backend && npm run worker

   # Terminal 3 — React Frontend
   cd frontend && npm install && npm run dev
   ```

4. **Alternative (Docker Compose):**
   ```bash
   docker compose up --build
   ```

## Security Controls
- **Cookie Sessions + CSRF:** Sessions use `HttpOnly`, `SameSite=Lax` cookies (`paynexa_session`) without `localStorage` token storage; state-changing cookie requests require matching `X-CSRF-Token` (`paynexa_csrf`).
- **API-Key Role Scoping:** API keys carry explicit roles (`developer`, `finance_ops`, `support`, `owner`) enforced by `requireMerchantScope`.
- **Webhook SSRF Protection:** Outbound webhook URLs are DNS-resolved, blocked against loopback/private/link-local/metadata IPs, pinned to the validated IP on connection, and delivered with redirects disabled.

## Running Automated Tests
```bash
# Unit, security & mocked-API tests (56 tests)
cd backend && npm test

# Live PostgreSQL + Redis integration, concurrency & benchmark suite (6 tests on isolated paynexa_test DB)
cd backend && npm run test:integration

# Frontend production build
cd frontend && npm run build
```

## Known Limitations
- Live stdout/file application log streaming is not persisted in PostgreSQL; logs emit as structured JSON to stdout.
- Docker Compose startup is unverified on machines without Docker installed.


## Payment Recovery & Manual Review

PayNexa automatically retries pending and unknown payment attempts using
provider status inquiries, bounded exponential backoff, and lease-based
worker claims. Recovery claim tokens prevent stale workers from persisting
payment outcomes. Attempts that exhaust the retry budget remain unknown
and are flagged for manual review instead of being incorrectly marked failed.