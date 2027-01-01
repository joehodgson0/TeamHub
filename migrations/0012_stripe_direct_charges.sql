-- Add Stripe Connect accounts and customers scoped to direct-charge accounts.
-- Existing Express accounts and payments remain available for legacy refunds.
-- Numbered 0012 on tidi because 0007-0011 already cover registration, calendar,
-- squad numbers, administration, and membership packages.

CREATE TABLE IF NOT EXISTS club_direct_stripe_accounts (
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  mode varchar NOT NULL CHECK (mode IN ('test', 'live')),
  stripe_account_id varchar NOT NULL UNIQUE,
  charges_enabled boolean NOT NULL DEFAULT false,
  payouts_enabled boolean NOT NULL DEFAULT false,
  details_submitted boolean NOT NULL DEFAULT false,
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT club_direct_stripe_accounts_pkey PRIMARY KEY (club_id, mode)
);

CREATE TABLE IF NOT EXISTS stripe_connected_customers (
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode varchar NOT NULL CHECK (mode IN ('test', 'live')),
  stripe_account_id varchar NOT NULL,
  stripe_customer_id varchar NOT NULL UNIQUE,
  created_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT stripe_connected_customers_pkey PRIMARY KEY (user_id, mode, stripe_account_id)
);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS stripe_account_id varchar,
  ADD COLUMN IF NOT EXISTS charge_type varchar,
  ADD COLUMN IF NOT EXISTS stripe_processing_fee_amount integer NOT NULL DEFAULT 0;

-- Every Stripe payment created by the previous implementation was a destination charge.
UPDATE payments
SET charge_type = 'destination'
WHERE provider = 'stripe' AND charge_type IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payments_charge_type_check'
  ) THEN
    ALTER TABLE payments
      ADD CONSTRAINT payments_charge_type_check
        CHECK (charge_type IS NULL OR charge_type IN ('direct', 'destination'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payments_stripe_fee_check'
  ) THEN
    ALTER TABLE payments
      ADD CONSTRAINT payments_stripe_fee_check
        CHECK (stripe_processing_fee_amount >= 0);
  END IF;
END $$;
