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
