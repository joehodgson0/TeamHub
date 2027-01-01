-- Club-wide events belong to a club rather than a single team.
-- Existing team events keep their team_id and are backfilled with the team's club.

ALTER TABLE events
  ALTER COLUMN team_id DROP NOT NULL;

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS club_id varchar REFERENCES clubs(id);

UPDATE events
SET club_id = teams.club_id
FROM teams
WHERE events.team_id = teams.id
  AND events.club_id IS NULL;

CREATE INDEX IF NOT EXISTS "IDX_events_club" ON events(club_id);
CREATE INDEX IF NOT EXISTS "IDX_events_team" ON events(team_id);

DO $$
BEGIN
  ALTER TABLE events
    ADD CONSTRAINT events_scope_check
    CHECK (team_id IS NOT NULL OR club_id IS NOT NULL);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
