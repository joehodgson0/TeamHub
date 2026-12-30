-- FR-04 Phase 1: membership card collection, saved-card consent, allocations,
-- receipts/reminders, and configurable entitlement gates.
-- Numbered 0013 because 0014 and 0015 are reserved for parallel PRs.

ALTER TABLE clubs
  ADD COLUMN IF NOT EXISTS membership_entitlement_gates jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE membership_payment_schedule_items
  ADD COLUMN IF NOT EXISTS amount_paid_pence integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_failure_at timestamp,
  ADD COLUMN IF NOT EXISTS last_failure_message varchar,
  ADD COLUMN IF NOT EXISTS last_reminder_sent_at timestamp,
  ADD COLUMN IF NOT EXISTS reminder_count integer NOT NULL DEFAULT 0;

UPDATE membership_payment_schedule_items
SET amount_paid_pence = amount_pence
WHERE status = 'paid' AND amount_paid_pence = 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'membership_payment_schedule_paid_check'
  ) THEN
    ALTER TABLE membership_payment_schedule_items
      ADD CONSTRAINT membership_payment_schedule_paid_check
        CHECK (amount_paid_pence >= 0 AND amount_paid_pence <= amount_pence);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'membership_payment_schedule_reminder_check'
  ) THEN
    ALTER TABLE membership_payment_schedule_items
      ADD CONSTRAINT membership_payment_schedule_reminder_check
        CHECK (reminder_count >= 0);
  END IF;
END $$;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS membership_subscription_id varchar REFERENCES membership_subscriptions(id) ON DELETE SET NULL;

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_assignment_target_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_assignment_target_check CHECK (
    (
      (fee_assignment_id IS NOT NULL)::int
      + (member_fee_assignment_id IS NOT NULL)::int
      + (membership_subscription_id IS NOT NULL)::int
    ) = 1
  );

CREATE TABLE IF NOT EXISTS membership_payment_allocations (
  id varchar PRIMARY KEY,
  payment_id varchar NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  schedule_item_id varchar NOT NULL REFERENCES membership_payment_schedule_items(id) ON DELETE RESTRICT,
  amount_pence integer NOT NULL CHECK (amount_pence > 0),
  applied_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_membership_payment_allocations_payment_item"
  ON membership_payment_allocations(payment_id, schedule_item_id);
CREATE INDEX IF NOT EXISTS "IDX_membership_payment_allocations_item"
  ON membership_payment_allocations(schedule_item_id);

CREATE TABLE IF NOT EXISTS membership_saved_payment_methods (
  id varchar PRIMARY KEY,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  mode varchar NOT NULL CHECK (mode IN ('test', 'live')),
  stripe_account_id varchar NOT NULL,
  stripe_customer_id varchar NOT NULL,
  stripe_payment_method_id varchar,
  consent_granted boolean NOT NULL DEFAULT false,
  consented_at timestamp,
  revoked_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_membership_saved_payment_methods_user_club_mode"
  ON membership_saved_payment_methods(user_id, club_id, mode);
