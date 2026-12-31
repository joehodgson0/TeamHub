-- FR-14: remove director and head coach. Coaches keep team-scoped tools and
-- may cover more than one team through users.team_ids. Existing head coaches
-- become coaches assigned to every team in that club. Director memberships
-- lose that role. Audit history may still contain the retired role names.
-- Numbered 0017 because open kit-shop work uses 0016.

ALTER TABLE staff_role_audits
  ADD COLUMN IF NOT EXISTS team_id varchar;

ALTER TABLE staff_role_audits
  DROP CONSTRAINT IF EXISTS staff_role_audits_role_check;

ALTER TABLE staff_role_audits
  ADD CONSTRAINT staff_role_audits_role_check
  CHECK (role IN ('coach', 'secretary', 'welfareOfficer', 'finance', 'headCoach', 'director'));

-- Assign every club team to current head coaches before the role rename.
UPDATE users AS u
SET team_ids = merged.team_ids,
    updated_at = now()
FROM (
  SELECT
    coach.user_id,
    COALESCE(
      (
        SELECT json_agg(DISTINCT team_id)
        FROM (
          SELECT jsonb_array_elements_text(COALESCE(existing.team_ids::jsonb, '[]'::jsonb)) AS team_id
          FROM users AS existing
          WHERE existing.id = coach.user_id
          UNION
          SELECT t.id
          FROM club_memberships AS membership
          JOIN teams AS t ON t.club_id = membership.club_id
          WHERE membership.user_id = coach.user_id
            AND membership.roles ? 'headCoach'
        ) AS combined
      ),
      '[]'::json
    ) AS team_ids
  FROM (
    SELECT DISTINCT user_id
    FROM club_memberships
    WHERE roles ? 'headCoach'
  ) AS coach
) AS merged
WHERE u.id = merged.user_id;

-- Record the conversion when a club manager can stand as the audit actor.
INSERT INTO staff_role_audits (id, actor_user_id, target_user_id, club_id, action, role, team_id, created_at)
SELECT
  'staff_audit_migrate_hc_' || md5(membership.user_id || ':' || membership.club_id || ':' || team.id),
  manager.user_id,
  membership.user_id,
  membership.club_id,
  'assign',
  'coach',
  team.id,
  now()
FROM club_memberships AS membership
JOIN teams AS team ON team.club_id = membership.club_id
JOIN LATERAL (
  SELECT club_memberships.user_id
  FROM club_memberships
  WHERE club_memberships.club_id = membership.club_id
    AND club_memberships.roles ? 'clubManager'
  ORDER BY club_memberships.user_id
  LIMIT 1
) AS manager ON true
WHERE membership.roles ? 'headCoach'
  AND NOT EXISTS (
    SELECT 1
    FROM staff_role_audits AS existing
    WHERE existing.id = 'staff_audit_migrate_hc_' || md5(membership.user_id || ':' || membership.club_id || ':' || team.id)
  );

INSERT INTO staff_role_audits (id, actor_user_id, target_user_id, club_id, action, role, created_at)
SELECT
  'staff_audit_migrate_dir_' || md5(membership.user_id || ':' || membership.club_id),
  manager.user_id,
  membership.user_id,
  membership.club_id,
  'remove',
  'director',
  now()
FROM club_memberships AS membership
JOIN LATERAL (
  SELECT club_memberships.user_id
  FROM club_memberships
  WHERE club_memberships.club_id = membership.club_id
    AND club_memberships.roles ? 'clubManager'
  ORDER BY club_memberships.user_id
  LIMIT 1
) AS manager ON true
WHERE membership.roles ? 'director'
  AND NOT EXISTS (
    SELECT 1
    FROM staff_role_audits AS existing
    WHERE existing.id = 'staff_audit_migrate_dir_' || md5(membership.user_id || ':' || membership.club_id)
  );

UPDATE club_memberships
SET roles = COALESCE((
  SELECT jsonb_agg(DISTINCT converted.role)
  FROM (
    SELECT CASE
      WHEN value = '"headCoach"'::jsonb THEN '"coach"'::jsonb
      ELSE value
    END AS role
    FROM jsonb_array_elements(club_memberships.roles) AS value
    WHERE value <> '"director"'::jsonb
  ) AS converted
), '[]'::jsonb),
    updated_at = now()
WHERE roles ? 'headCoach' OR roles ? 'director';

UPDATE users
SET roles = COALESCE((
  SELECT json_agg(DISTINCT converted.role)
  FROM (
    SELECT CASE
      WHEN value = 'headCoach' THEN 'coach'
      ELSE value
    END AS role
    FROM json_array_elements_text(COALESCE(users.roles, '[]'::json)) AS value
    WHERE value <> 'director'
  ) AS converted
), '[]'::json),
    updated_at = now()
WHERE roles::text LIKE '%headCoach%' OR roles::text LIKE '%director%';
