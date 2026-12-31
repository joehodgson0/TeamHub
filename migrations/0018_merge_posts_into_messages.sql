-- Merge legacy team/club posts into targeted club messages.
-- Numbered 0018 because parallel TiDI work uses 0016 for the kit shop and 0017
-- for staff-role changes. The posts table stays as a read-only legacy copy.

ALTER TABLE club_messages DROP CONSTRAINT IF EXISTS club_messages_kind_check;
ALTER TABLE club_messages
  ADD CONSTRAINT club_messages_kind_check
  CHECK (kind IN (
    'general',
    'urgent',
    'reminder',
    'attendance_request',
    'team_update',
    'match_report',
    'kit_notice',
    'event_notice'
  ));

ALTER TABLE club_messages
  ADD COLUMN IF NOT EXISTS send_email boolean NOT NULL DEFAULT true;
ALTER TABLE club_messages
  ADD COLUMN IF NOT EXISTS legacy_post_id varchar;

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_club_messages_legacy_post"
  ON club_messages(legacy_post_id);

INSERT INTO club_messages (
  id,
  club_id,
  sender_user_id,
  sender_role,
  kind,
  title,
  body,
  audience_type,
  audience_team_ids,
  audience_player_ids,
  status,
  sent_at,
  created_at,
  send_email,
  legacy_post_id
)
SELECT
  'msg_legacy_' || posts.id,
  COALESCE(posts.club_id, teams.club_id),
  posts.author_id,
  COALESCE(NULLIF(posts.author_role, ''), 'staff'),
  CASE
    WHEN posts.type = 'kit_request' THEN 'kit_notice'
    WHEN posts.type = 'player_request' THEN 'team_update'
    WHEN posts.team_id IS NOT NULL THEN 'team_update'
    ELSE 'general'
  END,
  posts.title,
  posts.content,
  CASE WHEN posts.team_id IS NOT NULL THEN 'teams' ELSE 'club' END,
  CASE WHEN posts.team_id IS NOT NULL THEN jsonb_build_array(posts.team_id) ELSE '[]'::jsonb END,
  '[]'::jsonb,
  'sent',
  posts.created_at,
  posts.created_at,
  false,
  posts.id
FROM posts
LEFT JOIN teams ON teams.id = posts.team_id
INNER JOIN users ON users.id = posts.author_id
WHERE COALESCE(posts.club_id, teams.club_id) IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM club_messages existing WHERE existing.legacy_post_id = posts.id
  );

-- Team-post guardians, including additional guardians.
INSERT INTO club_message_recipients (id, message_id, user_id, player_ids, inbox_status, read_at, created_at)
SELECT
  'msgrecip_legacy_' || md5(messages.id || ':' || guardians.user_id),
  messages.id,
  guardians.user_id,
  COALESCE(guardians.player_ids, '[]'::jsonb),
  'read',
  messages.created_at,
  messages.created_at
FROM club_messages messages
INNER JOIN posts ON posts.id = messages.legacy_post_id
INNER JOIN LATERAL (
  SELECT links.user_id, jsonb_agg(DISTINCT links.player_id) AS player_ids
  FROM (
    SELECT players.parent_id AS user_id, players.id AS player_id
    FROM players
    WHERE posts.team_id IS NOT NULL AND players.team_id = posts.team_id
    UNION
    SELECT player_guardians.user_id, player_guardians.player_id
    FROM player_guardians
    INNER JOIN players ON players.id = player_guardians.player_id
    WHERE posts.team_id IS NOT NULL AND players.team_id = posts.team_id
  ) links
  GROUP BY links.user_id
) guardians ON true
WHERE messages.legacy_post_id IS NOT NULL
  AND posts.team_id IS NOT NULL
  AND guardians.user_id <> messages.sender_user_id
ON CONFLICT (message_id, user_id) DO NOTHING;

-- Club-post guardians for every team in the club.
INSERT INTO club_message_recipients (id, message_id, user_id, player_ids, inbox_status, read_at, created_at)
SELECT
  'msgrecip_legacy_' || md5(messages.id || ':' || guardians.user_id),
  messages.id,
  guardians.user_id,
  COALESCE(guardians.player_ids, '[]'::jsonb),
  'read',
  messages.created_at,
  messages.created_at
FROM club_messages messages
INNER JOIN posts ON posts.id = messages.legacy_post_id
INNER JOIN LATERAL (
  SELECT links.user_id, jsonb_agg(DISTINCT links.player_id) AS player_ids
  FROM (
    SELECT players.parent_id AS user_id, players.id AS player_id
    FROM players
    INNER JOIN teams ON teams.id = players.team_id
    WHERE posts.team_id IS NULL AND teams.club_id = messages.club_id
    UNION
    SELECT player_guardians.user_id, player_guardians.player_id
    FROM player_guardians
    INNER JOIN players ON players.id = player_guardians.player_id
    INNER JOIN teams ON teams.id = players.team_id
    WHERE posts.team_id IS NULL AND teams.club_id = messages.club_id
  ) links
  GROUP BY links.user_id
) guardians ON true
WHERE messages.legacy_post_id IS NOT NULL
  AND posts.team_id IS NULL
  AND guardians.user_id <> messages.sender_user_id
ON CONFLICT (message_id, user_id) DO NOTHING;

-- Assigned coaches for team posts.
INSERT INTO club_message_recipients (id, message_id, user_id, player_ids, inbox_status, read_at, created_at)
SELECT
  'msgrecip_legacy_' || md5(messages.id || ':' || users.id),
  messages.id,
  users.id,
  '[]'::jsonb,
  'read',
  messages.created_at,
  messages.created_at
FROM club_messages messages
INNER JOIN posts ON posts.id = messages.legacy_post_id
INNER JOIN users ON COALESCE(users.team_ids::jsonb, '[]'::jsonb) ? posts.team_id
WHERE messages.legacy_post_id IS NOT NULL
  AND posts.team_id IS NOT NULL
  AND users.id <> messages.sender_user_id
ON CONFLICT (message_id, user_id) DO NOTHING;

-- Club staff for club-wide posts.
INSERT INTO club_message_recipients (id, message_id, user_id, player_ids, inbox_status, read_at, created_at)
SELECT
  'msgrecip_legacy_' || md5(messages.id || ':' || staff.user_id),
  messages.id,
  staff.user_id,
  '[]'::jsonb,
  'read',
  messages.created_at,
  messages.created_at
FROM club_messages messages
INNER JOIN posts ON posts.id = messages.legacy_post_id
INNER JOIN LATERAL (
  SELECT club_memberships.user_id
  FROM club_memberships
  WHERE club_memberships.club_id = messages.club_id
  UNION
  SELECT users.id
  FROM users
  WHERE (users.club_id = messages.club_id OR users.active_club_id = messages.club_id)
    AND users.roles::jsonb ?| array['coach', 'admin', 'clubManager', 'headCoach', 'secretary', 'welfareOfficer', 'director', 'finance']
) staff ON true
WHERE messages.legacy_post_id IS NOT NULL
  AND posts.team_id IS NULL
  AND staff.user_id <> messages.sender_user_id
ON CONFLICT (message_id, user_id) DO NOTHING;

INSERT INTO club_message_deliveries (
  id, message_id, recipient_user_id, channel, status, attempt_count, queued_at, sent_at, read_at
)
SELECT
  'msgdel_legacy_' || md5(recipients.message_id || ':' || recipients.user_id || ':inbox'),
  recipients.message_id,
  recipients.user_id,
  'inbox',
  'read',
  1,
  recipients.created_at,
  recipients.created_at,
  recipients.created_at
FROM club_message_recipients recipients
INNER JOIN club_messages messages ON messages.id = recipients.message_id
WHERE messages.legacy_post_id IS NOT NULL
ON CONFLICT (message_id, recipient_user_id, channel) DO NOTHING;

INSERT INTO club_message_audits (id, message_id, actor_user_id, action, audience_summary, created_at)
SELECT
  'msgaudit_legacy_' || md5(messages.id),
  messages.id,
  messages.sender_user_id,
  'sent',
  jsonb_build_object('legacyPostId', messages.legacy_post_id, 'migrated', true),
  messages.created_at
FROM club_messages messages
WHERE messages.legacy_post_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM club_message_audits audits WHERE audits.message_id = messages.id
  );
