-- PayLink PostgreSQL schema. Monetary values use NUMERIC(18,2), never floating point.
CREATE TABLE IF NOT EXISTS accounts (
  account_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role VARCHAR(20) NOT NULL CHECK (role IN ('CUSTOMER','AGENT','SUPPORT','ADMIN')),
  phone_number VARCHAR(32) NOT NULL UNIQUE,
  verification_level VARCHAR(20) NOT NULL DEFAULT 'BASIC' CHECK (verification_level IN ('BASIC','VERIFIED')),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','BLOCKED')),
  blocked_until TIMESTAMPTZ,
  commission_rate NUMERIC(5,2) CHECK (commission_rate IS NULL OR (commission_rate >= 0 AND commission_rate <= 100)),
  push_token TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallets (
  wallet_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES accounts(account_id),
  available_balance NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (available_balance >= 0),
  held_balance NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (held_balance >= 0),
  version BIGINT NOT NULL DEFAULT 0
);

-- A dedicated system wallet receives collected service fees. Replace the development
-- treasury account in production through a controlled provisioning process.
INSERT INTO accounts(account_id, role, phone_number, verification_level, status)
VALUES ('00000000-0000-0000-0000-000000000001', 'ADMIN', 'SYSTEM_TREASURY', 'VERIFIED', 'ACTIVE')
ON CONFLICT DO NOTHING;
INSERT INTO wallets(wallet_id, account_id, available_balance, held_balance, version)
VALUES ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 0, 0, 0)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS billers (
  biller_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  promo_start TIMESTAMPTZ,
  promo_end TIMESTAMPTZ,
  CHECK (promo_end IS NULL OR promo_start IS NULL OR promo_end > promo_start)
);

CREATE TABLE IF NOT EXISTS biller_services (
  service_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  biller_id UUID NOT NULL REFERENCES billers(biller_id),
  service_code VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  min_amount NUMERIC(18,2) NOT NULL CHECK (min_amount >= 0),
  max_amount NUMERIC(18,2) NOT NULL CHECK (max_amount >= min_amount),
  fee_type VARCHAR(20) NOT NULL CHECK (fee_type IN ('FIXED','PERCENTAGE','TIERED')),
  fee_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  required_inputs JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  transaction_id UUID PRIMARY KEY,
  customer_id UUID NOT NULL REFERENCES accounts(account_id),
  agent_id UUID REFERENCES accounts(account_id),
  service_id UUID NOT NULL REFERENCES biller_services(service_id),
  inquiry_id UUID,
  idempotency_key VARCHAR(255) NOT NULL UNIQUE,
  external_reference VARCHAR(255) NOT NULL UNIQUE,
  status VARCHAR(32) NOT NULL CHECK (status IN ('INITIATED','REJECTED','FUNDS_HELD','SENT_TO_BILLER','COMPLETED','FAILED','UNKNOWN','REFUNDED')),
  bill_amount NUMERIC(18,2) NOT NULL,
  fee_amount NUMERIC(18,2) NOT NULL,
  total_amount NUMERIC(18,2) NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_customer_created ON payment_transactions(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_status_created ON payment_transactions(status, created_at);

CREATE TABLE IF NOT EXISTS fund_holds (
  hold_id UUID PRIMARY KEY,
  wallet_id UUID NOT NULL REFERENCES wallets(wallet_id),
  transaction_id UUID NOT NULL UNIQUE REFERENCES payment_transactions(transaction_id),
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('ACTIVE','CAPTURED','RELEASED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  entry_id UUID PRIMARY KEY,
  wallet_id UUID NOT NULL REFERENCES wallets(wallet_id),
  transaction_id UUID REFERENCES payment_transactions(transaction_id),
  entry_type VARCHAR(30) NOT NULL CHECK (entry_type IN ('TOPUP','PAYMENT_DEBIT','FEE_CREDIT','COMMISSION','REFUND')),
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Required by the existing immutable ledger service for safe replay and balance calculation.
  direction VARCHAR(10) NOT NULL CHECK (direction IN ('DEBIT','CREDIT')),
  idempotency_key VARCHAR(255) NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_ledger_wallet_created ON ledger_entries(wallet_id, created_at);

CREATE TABLE IF NOT EXISTS bill_inquiries (
  inquiry_id UUID PRIMARY KEY,
  customer_id UUID NOT NULL REFERENCES accounts(account_id),
  service_id UUID NOT NULL REFERENCES biller_services(service_id),
  service_inputs JSONB NOT NULL,
  biller_inquiry_ref TEXT,
  bill_amount NUMERIC(18,2) NOT NULL,
  fee_amount NUMERIC(18,2) NOT NULL,
  total_amount NUMERIC(18,2) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bill_inquiries_expiry ON bill_inquiries(expires_at);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payment_inquiry') THEN
    ALTER TABLE payment_transactions ADD CONSTRAINT fk_payment_inquiry FOREIGN KEY (inquiry_id) REFERENCES bill_inquiries(inquiry_id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS notification_logs (
  notification_id UUID PRIMARY KEY,
  transaction_id UUID NOT NULL REFERENCES payment_transactions(transaction_id),
  channel VARCHAR(10) NOT NULL CHECK (channel IN ('SMS','PUSH','EMAIL')),
  delivery_status VARCHAR(20) NOT NULL CHECK (delivery_status IN ('PENDING','SENT','UNDELIVERED')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key VARCHAR(255) NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES accounts(account_id),
  event_type VARCHAR(40) NOT NULL,
  recipient TEXT NOT NULL,
  content TEXT NOT NULL,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_until TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notification_due ON notification_logs(delivery_status, next_attempt_at);

CREATE TABLE IF NOT EXISTS settlement_files (
  file_id UUID PRIMARY KEY,
  biller_id UUID NOT NULL REFERENCES billers(biller_id),
  settlement_date DATE NOT NULL,
  file_checksum VARCHAR(128) NOT NULL UNIQUE,
  processing_status VARCHAR(20) NOT NULL DEFAULT 'PROCESSING' CHECK (processing_status IN ('PROCESSING','COMPLETED','FAILED')),
  report JSONB,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS discrepancy_items (
  item_id UUID PRIMARY KEY,
  file_id UUID NOT NULL REFERENCES settlement_files(file_id),
  transaction_id UUID REFERENCES payment_transactions(transaction_id),
  external_reference VARCHAR(255) NOT NULL,
  discrepancy_type VARCHAR(40) NOT NULL CHECK (discrepancy_type IN ('MISSING_IN_PAYLINK','MISSING_IN_BILLER','AMOUNT_MISMATCH','STATUS_MISMATCH')),
  paylink_amount NUMERIC(18,2),
  biller_amount NUMERIC(18,2),
  details TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES accounts(account_id),
  action_type VARCHAR(100) NOT NULL,
  entity_id UUID,
  change_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The velocity rule needs a durable, deduplicated attempt history; it is not represented in the supplied ERD.
CREATE TABLE IF NOT EXISTS payment_velocity_attempts (
  account_id UUID NOT NULL REFERENCES accounts(account_id),
  payment_id UUID NOT NULL UNIQUE REFERENCES payment_transactions(transaction_id),
  attempted_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY(account_id, payment_id)
);
CREATE INDEX IF NOT EXISTS idx_velocity_account_time ON payment_velocity_attempts(account_id, attempted_at DESC);

-- Built-in biller catalog. Safe to run repeatedly; provider credentials remain in environment variables.
ALTER TABLE billers ADD COLUMN IF NOT EXISTS protocol VARCHAR(20);
ALTER TABLE billers ADD COLUMN IF NOT EXISTS processing_mode VARCHAR(20);
ALTER TABLE billers ADD COLUMN IF NOT EXISTS integration_notes TEXT;

INSERT INTO billers(code,name,protocol,processing_mode,integration_notes) VALUES
 ('ELECTROCO','ElectroCo','REST/JSON','SYNCHRONOUS','Electricity bills; meter-number inquiry; target response under one second; payment confirmed immediately.'),
 ('AQUACO','AquaCo','SOAP/XML','SYNCHRONOUS','Water bills; SOAP-style XML over HTTP; typically 2-4 seconds; provider-specific field names and error codes; rejects payments above bill amount.'),
 ('TOPUPNET','TopUpNet','REST/JSON','ASYNCHRONOUS','Mobile top-up; initially accepted, then final success or failure arrives through the configured callback URL.'),
 ('NETCO','NetCo','CSV','DAILY_BATCH','Internet bills; no live inquiry; submit daily payment CSV and process the next-morning result file.')
ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,protocol=EXCLUDED.protocol,processing_mode=EXCLUDED.processing_mode,integration_notes=EXCLUDED.integration_notes;

INSERT INTO biller_services(service_id,biller_id,service_code,name,min_amount,max_amount,fee_type,fee_config,required_inputs)
SELECT gen_random_uuid(), b.biller_id, v.service_code, v.service_name, 1.00, 100000.00, 'FIXED', '{"fixedAmount":"2.50"}'::jsonb, v.required_inputs::jsonb
FROM billers b
JOIN (VALUES
 ('ELECTROCO','ELECTRICITY','Electricity bill','[{"key":"meterNumber","isRequired":true,"validationRegex":"^[A-Za-z0-9-]{4,32}$"}]'),
 ('AQUACO','WATER','Water bill','[{"key":"accountNumber","isRequired":true,"validationRegex":"^[A-Za-z0-9-]{4,32}$"}]'),
 ('TOPUPNET','MOBILE_TOPUP','Mobile top-up','[{"key":"mobileNumber","isRequired":true,"validationRegex":"^01[0-9]{9}$"}]'),
 ('NETCO','INTERNET','Internet bill (daily batch)','[{"key":"accountNumber","isRequired":true,"validationRegex":"^[A-Za-z0-9-]{4,32}$"}]')
) AS v(biller_code,service_code,service_name,required_inputs) ON v.biller_code=b.code
ON CONFLICT(service_code) DO UPDATE SET name=EXCLUDED.name,required_inputs=EXCLUDED.required_inputs;
