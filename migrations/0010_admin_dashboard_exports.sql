-- FR-12: team programme tags for scoped administration filters, plus an
-- audit log for privileged CSV exports. Audit rows store who exported which
-- report, club scope, filters, and row count — never medical or personal payloads.

ALTER TABLE teams
  ADD COLUMN IF NOT EXISTS programme varchar;

CREATE INDEX IF NOT EXISTS "IDX_teams_club_programme"
  ON teams(club_id, programme);

CREATE TABLE IF NOT EXISTS admin_export_audits (
  id varchar PRIMARY KEY,
  actor_user_id varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  report_type varchar NOT NULL
    CHECK (report_type IN ('members', 'registrations', 'squad_numbers', 'fees')),
  field_scope varchar NOT NULL
    CHECK (field_scope IN ('general', 'finance', 'welfare')),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_count integer NOT NULL CHECK (row_count >= 0),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_admin_export_audits_club"
  ON admin_export_audits(club_id, created_at DESC);
CREATE INDEX IF NOT EXISTS "IDX_admin_export_audits_actor"
  ON admin_export_audits(actor_user_id, created_at DESC);
