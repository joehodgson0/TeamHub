-- FR-06: squad-number allocation. Numbers are unique per team and season while
-- a request, reservation, or approval is active. Club range defaults to 1-99.

ALTER TABLE clubs
  ADD COLUMN IF NOT EXISTS squad_number_min integer NOT NULL DEFAULT 1;

ALTER TABLE clubs
  ADD COLUMN IF NOT EXISTS squad_number_max integer NOT NULL DEFAULT 99;

DO $$
BEGIN
  ALTER TABLE clubs
    ADD CONSTRAINT clubs_squad_number_range_check
    CHECK (squad_number_min > 0 AND squad_number_max >= squad_number_min);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS squad_number_allocations (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  team_id varchar NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id varchar REFERENCES players(id) ON DELETE CASCADE,
  season varchar NOT NULL,
  number integer NOT NULL CHECK (number > 0),
  status varchar NOT NULL
    CHECK (status IN ('requested', 'reserved', 'approved', 'rejected', 'released')),
  requested_by varchar REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by varchar REFERENCES users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_squad_number_allocations_team_season"
  ON squad_number_allocations(team_id, season);
CREATE INDEX IF NOT EXISTS "IDX_squad_number_allocations_player"
  ON squad_number_allocations(player_id);
CREATE INDEX IF NOT EXISTS "IDX_squad_number_allocations_club"
  ON squad_number_allocations(club_id);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_squad_number_active_number"
  ON squad_number_allocations(team_id, season, number)
  WHERE status IN ('requested', 'reserved', 'approved');

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_squad_number_active_player"
  ON squad_number_allocations(team_id, season, player_id)
  WHERE player_id IS NOT NULL AND status IN ('requested', 'reserved', 'approved');

CREATE TABLE IF NOT EXISTS squad_number_history (
  id varchar PRIMARY KEY,
  allocation_id varchar NOT NULL REFERENCES squad_number_allocations(id) ON DELETE CASCADE,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  team_id varchar NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id varchar REFERENCES players(id) ON DELETE SET NULL,
  season varchar NOT NULL,
  from_number integer,
  to_number integer,
  from_status varchar,
  to_status varchar NOT NULL,
  actor_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_squad_number_history_allocation"
  ON squad_number_history(allocation_id);
CREATE INDEX IF NOT EXISTS "IDX_squad_number_history_team_season"
  ON squad_number_history(team_id, season);
