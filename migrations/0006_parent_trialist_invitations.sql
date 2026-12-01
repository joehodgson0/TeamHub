-- Trialist status is attached to the accepted invitation, leaving existing player
-- and standard team-invitation rows unchanged.
CREATE TABLE IF NOT EXISTS trialist_requests (
  id varchar PRIMARY KEY,
  team_id varchar NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  email varchar NOT NULL,
  requested_by varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status varchar NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'invited', 'rejected', 'accepted', 'expired')),
  token_hash varchar(64),
  reviewed_by varchar REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamp,
  invitation_expires_at timestamp,
  accepted_at timestamp,
  accepted_player_id varchar REFERENCES players(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_trialist_requests_team_status"
  ON trialist_requests(team_id, status);
CREATE INDEX IF NOT EXISTS "IDX_trialist_requests_requester"
  ON trialist_requests(requested_by);
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_trialist_requests_token_hash"
  ON trialist_requests(token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_trialist_requests_open_email"
  ON trialist_requests(team_id, email)
  WHERE status IN ('pending_review', 'invited');
