-- FR-09 Phase 1: targeted club messages, per-recipient inbox state,
-- channel delivery records (inbox, email, and queued push), and a sender audit.
-- Recipients are resolved on the server. Delivery rows never store family emails.
-- Numbered 0014 so parallel payment (0013) and staff-role (0015) migrations can land independently.

CREATE TABLE IF NOT EXISTS club_messages (
  id varchar PRIMARY KEY,
  club_id varchar NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  sender_user_id varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_role varchar NOT NULL,
  kind varchar NOT NULL
    CHECK (kind IN ('general', 'urgent', 'reminder', 'attendance_request')),
  title varchar NOT NULL,
  body text NOT NULL,
  audience_type varchar NOT NULL
    CHECK (audience_type IN ('club', 'teams', 'children', 'package')),
  audience_team_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  audience_player_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  audience_package_id varchar,
  policy_id varchar REFERENCES club_policies(id) ON DELETE SET NULL,
  link_url varchar,
  link_label varchar,
  event_id varchar REFERENCES events(id) ON DELETE SET NULL,
  scheduled_at timestamp,
  status varchar NOT NULL DEFAULT 'sending'
    CHECK (status IN ('scheduled', 'sending', 'sent')),
  sent_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_club_messages_club"
  ON club_messages(club_id, created_at DESC);
CREATE INDEX IF NOT EXISTS "IDX_club_messages_sender"
  ON club_messages(sender_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS "IDX_club_messages_scheduled"
  ON club_messages(status, scheduled_at);

CREATE TABLE IF NOT EXISTS club_message_recipients (
  id varchar PRIMARY KEY,
  message_id varchar NOT NULL REFERENCES club_messages(id) ON DELETE CASCADE,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  inbox_status varchar NOT NULL DEFAULT 'unread'
    CHECK (inbox_status IN ('unread', 'read')),
  read_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_club_message_recipients_message_user"
  ON club_message_recipients(message_id, user_id);
CREATE INDEX IF NOT EXISTS "IDX_club_message_recipients_user"
  ON club_message_recipients(user_id, inbox_status);

CREATE TABLE IF NOT EXISTS club_message_deliveries (
  id varchar PRIMARY KEY,
  message_id varchar NOT NULL REFERENCES club_messages(id) ON DELETE CASCADE,
  recipient_user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel varchar NOT NULL
    CHECK (channel IN ('inbox', 'email', 'push')),
  status varchar NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'failed', 'read')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error varchar,
  provider_message_id varchar,
  queued_at timestamp NOT NULL DEFAULT now(),
  sent_at timestamp,
  read_at timestamp
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_club_message_deliveries_unique"
  ON club_message_deliveries(message_id, recipient_user_id, channel);
CREATE INDEX IF NOT EXISTS "IDX_club_message_deliveries_status"
  ON club_message_deliveries(status, channel);

CREATE TABLE IF NOT EXISTS club_message_audits (
  id varchar PRIMARY KEY,
  message_id varchar NOT NULL REFERENCES club_messages(id) ON DELETE CASCADE,
  actor_user_id varchar NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action varchar NOT NULL
    CHECK (action IN ('created', 'scheduled', 'sent')),
  audience_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "IDX_club_message_audits_message"
  ON club_message_audits(message_id, created_at DESC);
CREATE INDEX IF NOT EXISTS "IDX_club_message_audits_actor"
  ON club_message_audits(actor_user_id, created_at DESC);
