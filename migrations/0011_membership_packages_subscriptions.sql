-- FR-03: versioned membership packages, bolt-ons, child subscriptions,
-- purchased-term snapshots, and pending payment schedules in integer pence.
-- Existing subscriptions keep their stored purchased terms when staff later edit an offer.

CREATE TABLE IF NOT EXISTS membership_packages (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  programme varchar,
  status varchar NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'archived')),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version > 0),
  created_by varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_membership_packages_club"
  ON membership_packages(club_id);
CREATE INDEX IF NOT EXISTS "IDX_membership_packages_club_status"
  ON membership_packages(club_id, status);

CREATE TABLE IF NOT EXISTS membership_package_versions (
  id varchar PRIMARY KEY,
  package_id varchar NOT NULL REFERENCES membership_packages(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  title varchar NOT NULL,
  description text,
  benefits jsonb NOT NULL DEFAULT '[]'::jsonb,
  billing_frequency varchar NOT NULL
    CHECK (billing_frequency IN ('monthly', 'termly', 'annual', 'one_off')),
  recurring_price_pence integer NOT NULL CHECK (recurring_price_pence > 0),
  initial_fee_pence integer NOT NULL DEFAULT 0 CHECK (initial_fee_pence >= 0),
  notice_period_days integer NOT NULL DEFAULT 30 CHECK (notice_period_days >= 0),
  allow_pause boolean NOT NULL DEFAULT true,
  allow_cancel boolean NOT NULL DEFAULT true,
  allow_change boolean NOT NULL DEFAULT true,
  created_by varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_membership_package_versions_package_version"
  ON membership_package_versions(package_id, version);

CREATE TABLE IF NOT EXISTS membership_bolt_ons (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  package_id varchar REFERENCES membership_packages(id) ON DELETE SET NULL,
  status varchar NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'archived')),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version > 0),
  created_by varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_membership_bolt_ons_club"
  ON membership_bolt_ons(club_id);
CREATE INDEX IF NOT EXISTS "IDX_membership_bolt_ons_package"
  ON membership_bolt_ons(package_id);

CREATE TABLE IF NOT EXISTS membership_bolt_on_versions (
  id varchar PRIMARY KEY,
  bolt_on_id varchar NOT NULL REFERENCES membership_bolt_ons(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  title varchar NOT NULL,
  description text,
  entitlement_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
  benefits jsonb NOT NULL DEFAULT '[]'::jsonb,
  billing_frequency varchar NOT NULL
    CHECK (billing_frequency IN ('monthly', 'termly', 'annual', 'one_off')),
  price_pence integer NOT NULL CHECK (price_pence > 0),
  created_by varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_membership_bolt_on_versions_bolt_on_version"
  ON membership_bolt_on_versions(bolt_on_id, version);

CREATE TABLE IF NOT EXISTS membership_subscriptions (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  player_id varchar NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  parent_user_id varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  package_id varchar NOT NULL REFERENCES membership_packages(id) ON DELETE RESTRICT,
  package_version_id varchar NOT NULL REFERENCES membership_package_versions(id) ON DELETE RESTRICT,
  package_version integer NOT NULL,
  purchased_title varchar NOT NULL,
  purchased_description text,
  purchased_programme varchar,
  purchased_benefits jsonb NOT NULL DEFAULT '[]'::jsonb,
  purchased_billing_frequency varchar NOT NULL
    CHECK (purchased_billing_frequency IN ('monthly', 'termly', 'annual', 'one_off')),
  purchased_recurring_price_pence integer NOT NULL CHECK (purchased_recurring_price_pence > 0),
  purchased_initial_fee_pence integer NOT NULL DEFAULT 0 CHECK (purchased_initial_fee_pence >= 0),
  purchased_notice_period_days integer NOT NULL DEFAULT 30 CHECK (purchased_notice_period_days >= 0),
  purchased_allow_pause boolean NOT NULL DEFAULT true,
  purchased_allow_cancel boolean NOT NULL DEFAULT true,
  purchased_allow_change boolean NOT NULL DEFAULT true,
  status varchar NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'cancel_pending', 'cancelled')),
  started_at timestamp NOT NULL DEFAULT now(),
  paused_at timestamp,
  cancel_requested_at timestamp,
  cancel_effective_at timestamp,
  ended_at timestamp,
  replaced_by_subscription_id varchar,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_membership_subscriptions_player"
  ON membership_subscriptions(player_id);
CREATE INDEX IF NOT EXISTS "IDX_membership_subscriptions_club"
  ON membership_subscriptions(club_id);
CREATE INDEX IF NOT EXISTS "IDX_membership_subscriptions_parent"
  ON membership_subscriptions(parent_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_membership_subscriptions_current_player"
  ON membership_subscriptions(player_id)
  WHERE status IN ('active', 'paused', 'cancel_pending');

CREATE TABLE IF NOT EXISTS membership_subscription_bolt_ons (
  id varchar PRIMARY KEY,
  subscription_id varchar NOT NULL REFERENCES membership_subscriptions(id) ON DELETE CASCADE,
  bolt_on_id varchar NOT NULL REFERENCES membership_bolt_ons(id) ON DELETE RESTRICT,
  bolt_on_version_id varchar NOT NULL REFERENCES membership_bolt_on_versions(id) ON DELETE RESTRICT,
  purchased_title varchar NOT NULL,
  purchased_entitlement_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
  purchased_benefits jsonb NOT NULL DEFAULT '[]'::jsonb,
  purchased_price_pence integer NOT NULL CHECK (purchased_price_pence > 0),
  purchased_billing_frequency varchar NOT NULL
    CHECK (purchased_billing_frequency IN ('monthly', 'termly', 'annual', 'one_off')),
  status varchar NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'cancelled')),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_membership_subscription_bolt_ons_subscription"
  ON membership_subscription_bolt_ons(subscription_id);

CREATE TABLE IF NOT EXISTS membership_payment_schedule_items (
  id varchar PRIMARY KEY,
  subscription_id varchar NOT NULL REFERENCES membership_subscriptions(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  player_id varchar NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  kind varchar NOT NULL CHECK (kind IN ('initial', 'recurring', 'bolt_on')),
  description varchar NOT NULL,
  amount_pence integer NOT NULL CHECK (amount_pence > 0),
  due_date timestamp NOT NULL,
  status varchar NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'overdue', 'cancelled')),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_membership_payment_schedule_subscription"
  ON membership_payment_schedule_items(subscription_id);
CREATE INDEX IF NOT EXISTS "IDX_membership_payment_schedule_player"
  ON membership_payment_schedule_items(player_id);
CREATE INDEX IF NOT EXISTS "IDX_membership_payment_schedule_club"
  ON membership_payment_schedule_items(club_id);
