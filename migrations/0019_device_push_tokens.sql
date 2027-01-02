-- Mobile push notifications: per-user device tokens, notification preferences,
-- and Expo receipt tracking. Apply after 0018, or use npm run db:push.

CREATE TABLE IF NOT EXISTS device_push_tokens (
  id varchar PRIMARY KEY,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id varchar NOT NULL,
  expo_push_token varchar NOT NULL,
  platform varchar NOT NULL
    CHECK (platform IN ('ios', 'android', 'web')),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  last_seen_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_device_push_tokens_user_device"
  ON device_push_tokens(user_id, device_id);
CREATE UNIQUE INDEX IF NOT EXISTS "IDX_device_push_tokens_token"
  ON device_push_tokens(expo_push_token);
CREATE INDEX IF NOT EXISTS "IDX_device_push_tokens_user"
  ON device_push_tokens(user_id);

CREATE TABLE IF NOT EXISTS user_notification_preferences (
  user_id varchar PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mute_general boolean NOT NULL DEFAULT false,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS push_tickets (
  id varchar PRIMARY KEY,
  delivery_id varchar NOT NULL REFERENCES club_message_deliveries(id) ON DELETE CASCADE,
  expo_push_token varchar NOT NULL,
  ticket_id varchar,
  status varchar NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'ok', 'error')),
  last_error varchar,
  created_at timestamp NOT NULL DEFAULT now(),
  checked_at timestamp
);

CREATE INDEX IF NOT EXISTS "IDX_push_tickets_status"
  ON push_tickets(status, created_at);
CREATE INDEX IF NOT EXISTS "IDX_push_tickets_delivery"
  ON push_tickets(delivery_id);
