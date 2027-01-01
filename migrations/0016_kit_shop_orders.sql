-- FR-05 Phase 1: club kit catalogue, parent baskets/orders, snapshotted lines,
-- and payment linkage. Numbered 0016 because 0014 is reserved for communications.
-- Apply after 0012, 0013 and 0015. Catalogue edits never rewrite purchased lines.

CREATE TABLE IF NOT EXISTS kit_catalogue_items (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name varchar NOT NULL,
  description text,
  image_url text,
  price_pence integer NOT NULL CHECK (price_pence >= 0),
  fulfilment_mode varchar NOT NULL CHECK (fulfilment_mode IN ('stock', 'made_to_order')),
  allow_initials boolean NOT NULL DEFAULT false,
  allow_name boolean NOT NULL DEFAULT false,
  allow_squad_number boolean NOT NULL DEFAULT false,
  status varchar NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by varchar REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_kit_catalogue_items_club_status"
  ON kit_catalogue_items(club_id, status);

CREATE TABLE IF NOT EXISTS kit_catalogue_variants (
  id varchar PRIMARY KEY,
  item_id varchar NOT NULL REFERENCES kit_catalogue_items(id) ON DELETE CASCADE,
  size_label varchar NOT NULL,
  stock_quantity integer CHECK (stock_quantity IS NULL OR stock_quantity >= 0),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (item_id, size_label)
);

CREATE TABLE IF NOT EXISTS kit_baskets (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  parent_user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id varchar NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (parent_user_id, player_id)
);

CREATE TABLE IF NOT EXISTS kit_basket_lines (
  id varchar PRIMARY KEY,
  basket_id varchar NOT NULL REFERENCES kit_baskets(id) ON DELETE CASCADE,
  item_id varchar NOT NULL REFERENCES kit_catalogue_items(id) ON DELETE RESTRICT,
  variant_id varchar NOT NULL REFERENCES kit_catalogue_variants(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  initials varchar,
  personalised_name varchar,
  squad_number integer CHECK (squad_number IS NULL OR squad_number > 0),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_kit_basket_lines_basket"
  ON kit_basket_lines(basket_id);

CREATE TABLE IF NOT EXISTS kit_orders (
  id varchar PRIMARY KEY,
  order_ref varchar NOT NULL,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE RESTRICT,
  parent_user_id varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  player_id varchar NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  team_id varchar NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  payment_status varchar NOT NULL DEFAULT 'pending_payment'
    CHECK (payment_status IN ('pending_payment', 'paid', 'cancelled', 'refunded')),
  fulfilment_status varchar NOT NULL DEFAULT 'none'
    CHECK (fulfilment_status IN ('none', 'awaiting_fulfilment', 'sent_to_supplier', 'ready_for_collection', 'dispatched', 'completed', 'cancelled')),
  total_pence integer NOT NULL CHECK (total_pence >= 0),
  amount_paid_pence integer NOT NULL DEFAULT 0 CHECK (amount_paid_pence >= 0),
  idempotency_key varchar NOT NULL,
  paid_at timestamp,
  cancelled_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (club_id, order_ref),
  UNIQUE (parent_user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS "IDX_kit_orders_club_status"
  ON kit_orders(club_id, payment_status, fulfilment_status);
CREATE INDEX IF NOT EXISTS "IDX_kit_orders_parent"
  ON kit_orders(parent_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS "IDX_kit_orders_player"
  ON kit_orders(player_id);

CREATE TABLE IF NOT EXISTS kit_order_lines (
  id varchar PRIMARY KEY,
  order_id varchar NOT NULL REFERENCES kit_orders(id) ON DELETE CASCADE,
  item_id varchar REFERENCES kit_catalogue_items(id) ON DELETE SET NULL,
  variant_id varchar REFERENCES kit_catalogue_variants(id) ON DELETE SET NULL,
  item_name varchar NOT NULL,
  item_description text,
  size_label varchar NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price_pence integer NOT NULL CHECK (unit_price_pence >= 0),
  line_total_pence integer NOT NULL CHECK (line_total_pence >= 0),
  fulfilment_mode varchar NOT NULL CHECK (fulfilment_mode IN ('stock', 'made_to_order')),
  initials varchar,
  personalised_name varchar,
  squad_number integer CHECK (squad_number IS NULL OR squad_number > 0),
  squad_allocation_id varchar REFERENCES squad_number_allocations(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_kit_order_lines_order"
  ON kit_order_lines(order_id);

CREATE TABLE IF NOT EXISTS kit_order_status_history (
  id varchar PRIMARY KEY,
  order_id varchar NOT NULL REFERENCES kit_orders(id) ON DELETE CASCADE,
  actor_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
  from_payment_status varchar,
  to_payment_status varchar NOT NULL,
  from_fulfilment_status varchar,
  to_fulfilment_status varchar NOT NULL,
  note varchar,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_kit_order_status_history_order"
  ON kit_order_status_history(order_id, created_at);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS kit_order_id varchar REFERENCES kit_orders(id) ON DELETE SET NULL;

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_assignment_target_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_assignment_target_check CHECK (
    (
      (fee_assignment_id IS NOT NULL)::int
      + (member_fee_assignment_id IS NOT NULL)::int
      + (membership_subscription_id IS NOT NULL)::int
      + (kit_order_id IS NOT NULL)::int
    ) = 1
  );

ALTER TABLE admin_export_audits DROP CONSTRAINT IF EXISTS admin_export_audits_report_check;
ALTER TABLE admin_export_audits
  ADD CONSTRAINT admin_export_audits_report_check
    CHECK (report_type IN ('members', 'registrations', 'squad_numbers', 'fees', 'kit_orders'));
