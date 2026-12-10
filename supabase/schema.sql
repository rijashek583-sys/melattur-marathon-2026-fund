-- Melattur Marathon 2026 — Supabase PostgreSQL Schema with Row Level Security (RLS)
-- Run this in Supabase SQL Editor if enabling Supabase PostgreSQL backend.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Single-source-of-truth ledger snapshot + relational audit tables
CREATE TABLE IF NOT EXISTS marathon_ledger_state (
  id TEXT PRIMARY KEY DEFAULT 'prod_main',
  ledger_json JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT NOT NULL DEFAULT 'system'
);

-- 2. Immutable Financial Transactions Ledger
CREATE TABLE IF NOT EXISTS financial_transactions (
  id TEXT PRIMARY KEY,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('registration_income', 'partial_payment', 'expense', 'platform_settlement', 'refund', 'correction')),
  team_id TEXT,
  amount_paise BIGINT NOT NULL,
  reference TEXT UNIQUE,
  payment_method TEXT,
  tx_date DATE,
  description TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  voided BOOLEAN NOT NULL DEFAULT FALSE
);

-- 3. Immutable Audit Log
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_role TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Rate Limiting Table (Login protection)
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  ip_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security on all tables
ALTER TABLE marathon_ledger_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_rate_limits ENABLE ROW LEVEL SECURITY;

-- Deny all direct anon/public client access (all reads/writes go through authenticated Vercel API routes using service_role)
CREATE POLICY "deny_public_ledger" ON marathon_ledger_state FOR ALL USING (false);
CREATE POLICY "deny_public_transactions" ON financial_transactions FOR ALL USING (false);
CREATE POLICY "deny_public_audit" ON audit_logs FOR ALL USING (false);
CREATE POLICY "deny_public_ratelimit" ON auth_rate_limits FOR ALL USING (false);
