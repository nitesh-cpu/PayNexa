# PayNexa — Payment Gateway with Intelligent Automation

> **Simulated Payment Environment (SRS v1.1):** This initial release uses a deterministic payment simulator behind a strict Provider Adapter boundary. No real money is collected, moved, or settled.

## Architecture Overview
See [PayNexa_HLD.md](./PayNexa_HLD.md) for the complete High-Level Design.
- **Frontend:** React + JavaScript + Tailwind CSS (`frontend/`) — Light Merchant Dashboard, Hosted Checkout UI, and Dark Admin/Ops Console.
- **Backend API:** Node.js + Express.js (`backend/src/server.js`) — Modular Monolith with RBAC, Idempotency, Double-Entry Ledger, Refunds, Settlements, Reconciliation, Risk Rules & Optional Advisory ML.
- **Workers:** Dedicated BullMQ + Redis worker process (`backend/src/workers/index.js`) — Transactional Outbox Publisher, HMAC-signed Webhook Delivery with exponential backoff & DLQ, Smart Payment Recovery, Risk Evaluation, and Reconciliation.
- **Database:** PostgreSQL (`backend/src/db/migrations/`) — Authoritative financial source of truth.

## Quick Start (Cloud/External PostgreSQL & Redis)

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
   # Terminal 1 — Express API
   cd backend && npm run dev

   # Terminal 2 — Background Workers (Outbox, Webhooks, Recovery, Risk)
   cd backend && npm run worker

   # Terminal 3 — React Frontend
   cd frontend && npm install && npm run dev
   ```

4. **Alternative (Docker Compose):**
   ```bash
   docker compose up --build
   ```

## Running Automated Tests
```bash
cd backend && npm test
cd frontend && npm run build
```
