-- FR-01 / FR-02: registration progress, trialist membership, payment waivers,
-- and versioned club policies. Existing players are backfilled as full members
-- so current team access is preserved. Trial expiry is club-level and off by default.

ALTER TABLE clubs
  ADD COLUMN IF NOT EXISTS trial_expiry_days integer;

CREATE TABLE IF NOT EXISTS player_registrations (
  id varchar PRIMARY KEY,
  player_id varchar NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  team_id varchar NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  membership_status varchar NOT NULL DEFAULT 'trialist'
    CHECK (membership_status IN ('trialist', 'full_member')),
  registration_status varchar NOT NULL DEFAULT 'draft'
    CHECK (registration_status IN ('draft', 'in_progress', 'ready', 'promoted')),
  draft_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  trial_started_at timestamp NOT NULL DEFAULT now(),
  trial_expires_at timestamp,
  promoted_by varchar REFERENCES users(id) ON DELETE SET NULL,
  promoted_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_player_registrations_player"
  ON player_registrations(player_id);
CREATE INDEX IF NOT EXISTS "IDX_player_registrations_club"
  ON player_registrations(club_id);
CREATE INDEX IF NOT EXISTS "IDX_player_registrations_team"
  ON player_registrations(team_id);

CREATE TABLE IF NOT EXISTS payment_waivers (
  id varchar PRIMARY KEY,
  player_id varchar NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  authorised_by varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_payment_waivers_player"
  ON payment_waivers(player_id);
CREATE INDEX IF NOT EXISTS "IDX_payment_waivers_club"
  ON payment_waivers(club_id);

CREATE TABLE IF NOT EXISTS club_policies (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  programme varchar,
  title varchar NOT NULL,
  required boolean NOT NULL DEFAULT true,
  current_version integer NOT NULL DEFAULT 1,
  created_by varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_club_policies_club"
  ON club_policies(club_id);

CREATE TABLE IF NOT EXISTS club_policy_versions (
  id varchar PRIMARY KEY,
  policy_id varchar NOT NULL REFERENCES club_policies(id) ON DELETE CASCADE,
  version integer NOT NULL,
  body text NOT NULL,
  published_by varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  published_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_club_policy_versions_policy_version"
  ON club_policy_versions(policy_id, version);

CREATE TABLE IF NOT EXISTS policy_responses (
  id varchar PRIMARY KEY,
  player_id varchar NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  policy_id varchar NOT NULL REFERENCES club_policies(id) ON DELETE CASCADE,
  policy_version_id varchar NOT NULL REFERENCES club_policy_versions(id) ON DELETE RESTRICT,
  version integer NOT NULL,
  guardian_user_id varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  response varchar NOT NULL CHECK (response IN ('accepted', 'declined')),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_policy_responses_player"
  ON policy_responses(player_id);
CREATE INDEX IF NOT EXISTS "IDX_policy_responses_policy"
  ON policy_responses(policy_id);
CREATE INDEX IF NOT EXISTS "IDX_policy_responses_club"
  ON policy_responses(club_id);

INSERT INTO player_registrations (
  id, player_id, club_id, team_id, membership_status, registration_status,
  trial_started_at, created_at, updated_at
)
SELECT
  'preg_' || p.id,
  p.id,
  t.club_id,
  p.team_id,
  CASE
    WHEN EXISTS (
      SELECT 1 FROM trialist_requests tr
      WHERE tr.accepted_player_id = p.id AND tr.status = 'accepted'
    ) THEN 'trialist'
    ELSE 'full_member'
  END,
  CASE
    WHEN EXISTS (
      SELECT 1 FROM trialist_requests tr
      WHERE tr.accepted_player_id = p.id AND tr.status = 'accepted'
    ) THEN 'in_progress'
    ELSE 'promoted'
  END,
  COALESCE(p.created_at, now()),
  now(),
  now()
FROM players p
JOIN teams t ON t.id = p.team_id
WHERE NOT EXISTS (
  SELECT 1 FROM player_registrations pr WHERE pr.player_id = p.id
);
