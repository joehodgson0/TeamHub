-- FR-14 Phase 1: club-scoped staff roles and an audit trail for privileged
-- assignment. Role values live in club_memberships.roles JSON. Audit rows
-- store actor, target, club, action and role — never medical or personal payloads.
-- Numbered 0015 because parallel TiDI work uses 0013 for payments and 0014
-- for communications.

CREATE TABLE IF NOT EXISTS staff_role_audits (
  id varchar PRIMARY KEY,
  actor_user_id varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  action varchar NOT NULL CHECK (action IN ('assign', 'remove')),
  role varchar NOT NULL CHECK (role IN ('coach', 'headCoach', 'secretary', 'welfareOfficer', 'director', 'finance')),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_staff_role_audits_club"
  ON staff_role_audits(club_id, created_at DESC);
CREATE INDEX IF NOT EXISTS "IDX_staff_role_audits_target"
  ON staff_role_audits(target_user_id, created_at DESC);
