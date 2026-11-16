-- Adds per-club membership, manager approvals, configurable fee plans,
-- simulated payment methods, platform commission accounting, and refund requests.
-- Existing club roles are copied into memberships; legacy user fields remain intact.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS active_club_id varchar;

UPDATE users
SET active_club_id = club_id
WHERE active_club_id IS NULL
  AND club_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM clubs c WHERE c.id = users.club_id);

ALTER TABLE clubs
  ADD COLUMN IF NOT EXISTS platform_fee_bps integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS club_memberships (
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  roles jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT club_memberships_pkey PRIMARY KEY (user_id, club_id)
);

CREATE INDEX IF NOT EXISTS "IDX_club_memberships_club" ON club_memberships(club_id);

INSERT INTO club_memberships (user_id, club_id, roles)
SELECT u.id, u.club_id,
  COALESCE(
    (
      SELECT jsonb_agg(DISTINCT role)
      FROM jsonb_array_elements_text(u.roles::jsonb) AS role
      WHERE role IN ('coach', 'parent')
    ),
    '[]'::jsonb
  )
FROM users u
WHERE u.club_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM clubs c WHERE c.id = u.club_id)
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(u.roles::jsonb) AS role
    WHERE role IN ('coach', 'parent')
  )
ON CONFLICT (user_id, club_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS club_manager_applications (
  id varchar PRIMARY KEY,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  applicant_name varchar NOT NULL,
  requested_club_name varchar NOT NULL,
  requested_club_id varchar REFERENCES clubs(id) ON DELETE SET NULL,
  request_new_club boolean NOT NULL DEFAULT false,
  status varchar NOT NULL DEFAULT 'pending',
  review_note text,
  reviewed_by varchar REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  reviewed_at timestamp,
  CONSTRAINT club_manager_application_status_check
    CHECK (status IN ('pending', 'approved', 'rejected'))
);

CREATE INDEX IF NOT EXISTS "IDX_club_manager_applications_user"
  ON club_manager_applications(user_id);
CREATE INDEX IF NOT EXISTS "IDX_club_manager_applications_status"
  ON club_manager_applications(status);

CREATE TABLE IF NOT EXISTS fee_plans (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name varchar NOT NULL,
  description text,
  audience varchar NOT NULL CHECK (audience IN ('parent', 'coach', 'midweek', 'custom')),
  frequency varchar NOT NULL CHECK (frequency IN ('once', 'weekly', 'monthly', 'custom')),
  amount integer NOT NULL CHECK (amount > 0),
  currency varchar(3) NOT NULL DEFAULT 'gbp',
  due_dates jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_type varchar NOT NULL DEFAULT 'all' CHECK (target_type IN ('all', 'teams', 'people')),
  target_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_by varchar NOT NULL REFERENCES users(id),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_fee_plans_club" ON fee_plans(club_id);

ALTER TABLE fees
  ADD COLUMN IF NOT EXISTS fee_plan_id varchar REFERENCES fee_plans(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS audience varchar;

CREATE TABLE IF NOT EXISTS member_fee_assignments (
  id varchar PRIMARY KEY,
  fee_id varchar NOT NULL REFERENCES fees(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status varchar NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'overdue', 'partial', 'cancelled')),
  amount_due integer NOT NULL CHECK (amount_due > 0),
  amount_paid integer NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  paid_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_member_fee_assignments_user" ON member_fee_assignments(user_id);
CREATE INDEX IF NOT EXISTS "IDX_member_fee_assignments_club" ON member_fee_assignments(club_id);
CREATE INDEX IF NOT EXISTS "IDX_member_fee_assignments_fee" ON member_fee_assignments(fee_id);

ALTER TABLE payments
  ALTER COLUMN fee_assignment_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS member_fee_assignment_id varchar
    REFERENCES member_fee_assignments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS refunded_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS commission_bps integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS platform_fee_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS club_net_amount integer NOT NULL DEFAULT 0;

ALTER TABLE payments
  ADD CONSTRAINT payments_assignment_target_check
    CHECK ((fee_assignment_id IS NOT NULL) <> (member_fee_assignment_id IS NOT NULL)),
  ADD CONSTRAINT payments_commission_bps_check
    CHECK (commission_bps >= 0 AND commission_bps <= 10000);

CREATE TABLE IF NOT EXISTS mock_payment_methods (
  id varchar PRIMARY KEY,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type varchar NOT NULL CHECK (type IN ('card', 'apple_pay', 'google_pay', 'bank_debit')),
  label varchar NOT NULL,
  last_four varchar(4) CHECK (last_four IS NULL OR last_four ~ '^[0-9]{4}$'),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_mock_payment_methods_user" ON mock_payment_methods(user_id);

CREATE TABLE IF NOT EXISTS refund_requests (
  id varchar PRIMARY KEY,
  payment_id varchar NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  requested_by_user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount > 0),
  destination_label varchar NOT NULL,
  status varchar NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'issued')),
  handled_by_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
  decision_note text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_refund_requests_club" ON refund_requests(club_id);
CREATE INDEX IF NOT EXISTS "IDX_refund_requests_payment" ON refund_requests(payment_id);
