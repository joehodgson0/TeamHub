import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const { clubs, players, teams, trialistRequests, users } = await import("@shared/schema");
const { acceptTrialistInvitation } = await import("./trialistRequestService.ts");

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const ids = {
  clubA: `club_${randomUUID()}`,
  teamA: `team_${randomUUID()}`,
  requester: `user_${randomUUID()}`,
  invited: `user_${randomUUID()}`,
  other: `user_${randomUUID()}`,
};

const invitedEmail = `invited-${ids.invited}@example.test`;
const token = randomBytes(32).toString("hex");

before(async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  await db.insert(clubs).values({ id: ids.clubA, name: "Invite Club", code: `IC${suffix}` });
  await db.insert(teams).values({
    id: ids.teamA,
    name: "Invite Team",
    ageGroup: "U10",
    code: `IT${suffix}`,
    clubId: ids.clubA,
    playerIds: [],
  });
  await db.insert(users).values([
    {
      id: ids.requester,
      email: `requester-${ids.requester}@example.test`,
      password: "hashed",
      firstName: "Req",
      lastName: "Parent",
      roles: ["parent"],
      clubId: ids.clubA,
      activeClubId: ids.clubA,
      teamIds: [],
    },
    {
      id: ids.invited,
      email: invitedEmail,
      password: "hashed",
      firstName: "Invited",
      lastName: "Parent",
      roles: ["parent"],
      clubId: null,
      activeClubId: null,
      teamIds: [],
    },
    {
      id: ids.other,
      email: `other-${ids.other}@example.test`,
      password: "hashed",
      firstName: "Other",
      lastName: "Parent",
      roles: ["parent"],
      clubId: null,
      activeClubId: null,
      teamIds: [],
    },
  ]);
  await db.insert(trialistRequests).values({
    id: randomUUID(),
    teamId: ids.teamA,
    email: invitedEmail,
    requestedBy: ids.requester,
    status: "invited",
    tokenHash: hashToken(token),
    invitationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
});

test("accepting a trialist invite with the wrong account does not reveal the invited email", async () => {
  const error = await acceptTrialistInvitation({
    token,
    userId: ids.other,
    dependentName: "Ava Cole",
    dependentDateOfBirth: new Date("2016-04-12"),
  }).catch((caught) => caught);
  assert.equal(error.statusCode, 403);
  assert.equal(String(error.message).includes(invitedEmail), false);
  assert.match(String(error.message), /invited email address/);
});

test("accepting a trialist invite stores the child's first and last name", async () => {
  const accepted = await acceptTrialistInvitation({
    token,
    userId: ids.invited,
    dependentName: "Ava Cole",
    dependentDateOfBirth: new Date("2016-04-12"),
  });
  const [player] = await db.select().from(players).where(eq(players.id, accepted.player.id));
  assert.equal(player.name, "Ava Cole");
  assert.equal(player.firstName, "Ava");
  assert.equal(player.lastName, "Cole");
});
