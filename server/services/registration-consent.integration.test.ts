import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const {
  clubs,
  events,
  feeAssignments,
  feeEnrollments,
  fees,
  playerGuardians,
  playerRegistrations,
  players,
  teams,
  users,
} = await import("@shared/schema");
const {
  acceptClubPolicy,
  createClubPolicy,
  getOutstandingConsentForParent,
  getPlayerConsentHistory,
  publishClubPolicyVersion,
} = await import("./consentService.ts");
const {
  getRegistrationReadiness,
  promoteTrialist,
  recordPaymentWaiver,
  saveRegistrationDraft,
  startPlayerRegistration,
} = await import("./registrationService.ts");
const { listVisibleEventsForUser, getVisibleEventForUser } = await import("./eventVisibilityService.ts");

type Fixture = {
  clubA: string;
  clubB: string;
  teamA: string;
  teamB: string;
  parentA: string;
  parentB: string;
  coachA: string;
  coachOther: string;
  managerA: string;
  childA: string;
  childB: string;
  trainingId: string;
  matchId: string;
};

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  coachA: `user_${randomUUID()}`,
  coachOther: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
};

async function insertUser(id: string, email: string, roles: string[], clubId: string, teamIds: string[] = []) {
  await db.insert(users).values({
    id,
    email,
    password: "hashed",
    firstName: email.split("@")[0],
    lastName: "Test",
    roles: roles as any,
    clubId,
    activeClubId: clubId,
    teamIds,
  });
}

async function seed(): Promise<Fixture> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const teamACode = `TA${suffix}`;
  const teamBCode = `TB${suffix}`;
  await db.insert(clubs).values([
    { id: ids.clubA, name: "Club A", code: `CA${suffix}` },
    { id: ids.clubB, name: "Club B", code: `CB${suffix}` },
  ]);
  await db.insert(teams).values([
    { id: ids.teamA, name: "Team A", ageGroup: "U10", code: teamACode, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamB, name: "Team B", ageGroup: "U11", code: teamBCode, clubId: ids.clubB, playerIds: [] },
  ]);
  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.coachA, `coach-a-${ids.coachA}@example.test`, ["coach"], ids.clubA, [ids.teamA]);
  await insertUser(ids.coachOther, `coach-other-${ids.coachOther}@example.test`, ["coach"], ids.clubA, []);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);

  const childA = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: teamACode,
  });
  const childB = await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Ben Shaw",
    dateOfBirth: new Date("2015-03-10"),
    teamCode: teamBCode,
  });

  const trainingId = `event_${randomUUID()}`;
  const matchId = `event_${randomUUID()}`;
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await db.insert(events).values([
    { id: trainingId, type: "training", location: "Pitch 1", startTime: start, endTime: end, teamId: ids.teamA },
    { id: matchId, type: "match", location: "Pitch 2", startTime: start, endTime: end, teamId: ids.teamA, opponent: "Rovers" },
  ]);

  return {
    ...ids,
    childA: childA.player.id,
    childB: childB.player.id,
    trainingId,
    matchId,
  };
}

let fixture: Fixture;

before(async () => {
  fixture = await seed();
});

after(async () => {
  // Leave fixture rows in the local test database; IDs are unique per run.
});

async function completeForms(playerId: string, parentUserId: string) {
  await saveRegistrationDraft({
    playerId,
    actorUserId: parentUserId,
    draft: {
      firstName: "Ava",
      lastName: "Cole",
      dateOfBirth: "2016-04-12",
      townCity: "Beckenham",
      countyRegion: "Kent",
      postCode: "BR3 1AA",
      country: "United Kingdom",
      emergencyContacts: [{ firstName: "Sam", lastName: "Cole", mobilePhone: "07700900123" }],
    },
  });
}

async function createRequiredAndOptionalPolicies(clubId: string, managerId: string) {
  const required = await createClubPolicy({
    clubId,
    actorUserId: managerId,
    title: "Player code of conduct",
    body: "Play fairly.",
    required: true,
  });
  const optional = await createClubPolicy({
    clubId,
    actorUserId: managerId,
    title: "Photography permission",
    body: "Photos may be used on the club website.",
    required: false,
  });
  return { required, optional };
}

async function setUpScheduleAndUnpaidFee(playerId: string, teamId: string, clubId: string, parentUserId: string) {
  const enrollmentId = `feeenr_${randomUUID()}`;
  await db.insert(feeEnrollments).values({
    id: enrollmentId,
    clubId,
    season: "2026/27",
    playerId,
    teamId,
    parentUserId,
    feeType: "no_midweek",
    paymentOption: "installments",
    totalAmount: 25000,
    status: "active",
  });
  const feeId = `fee_${randomUUID()}`;
  await db.insert(fees).values({
    id: feeId,
    clubId,
    name: "2026/27 Season Fees - Installment 1",
    amount: 2500,
    dueDate: new Date("2026-09-01"),
    category: "subscription",
    createdBy: parentUserId,
  });
  const assignmentId = `fa_${randomUUID()}`;
  await db.insert(feeAssignments).values({
    id: assignmentId,
    feeId,
    playerId,
    teamId,
    status: "pending",
    amountDue: 2500,
    amountPaid: 0,
    season: "2026/27",
    enrollmentId,
    installmentNumber: 1,
  });
  return assignmentId;
}

test("trialist can view training but cannot retrieve matches from list or detail", async () => {
  const listed = await listVisibleEventsForUser(fixture.parentA);
  assert.equal(listed.some((event) => event.id === fixture.trainingId), true);
  assert.equal(listed.some((event) => event.id === fixture.matchId), false);

  const training = await getVisibleEventForUser(fixture.parentA, fixture.trainingId);
  assert.equal(training?.id, fixture.trainingId);
  const match = await getVisibleEventForUser(fixture.parentA, fixture.matchId);
  assert.equal(match, null);
});

test("one linked guardian can accept required policies and declining optional consent does not block registration", async () => {
  const { required, optional } = await createRequiredAndOptionalPolicies(fixture.clubA, fixture.managerA);
  await completeForms(fixture.childA, fixture.parentA);
  await acceptClubPolicy({
    playerId: fixture.childA,
    actorUserId: fixture.parentA,
    policyId: required.policy.id,
    response: "accepted",
  });
  await acceptClubPolicy({
    playerId: fixture.childA,
    actorUserId: fixture.parentA,
    policyId: optional.policy.id,
    response: "declined",
  });

  const readiness = await getRegistrationReadiness(fixture.childA);
  assert.equal(readiness.checks.requiredConsent, true);
  assert.equal(readiness.missing.includes("required_consent"), false);
});

test("promotion is blocked when forms, required consent, payment schedule, or initial payment/waiver is missing", async () => {
  const blocked = await promoteTrialist({
    playerId: fixture.childA,
    actorUserId: fixture.coachA,
  }).catch((error) => error);
  assert.equal(blocked.statusCode, 409);
  assert.ok(Array.isArray(blocked.missing));
  assert.ok(blocked.missing.length > 0);

  const unassigned = await promoteTrialist({
    playerId: fixture.childA,
    actorUserId: fixture.coachOther,
  }).catch((error) => error);
  assert.equal(unassigned.statusCode, 403);
});

test("waiver records staff, reason and date without marking unpaid fees as paid", async () => {
  const assignmentId = await setUpScheduleAndUnpaidFee(fixture.childA, fixture.teamA, fixture.clubA, fixture.parentA);
  const waiver = await recordPaymentWaiver({
    playerId: fixture.childA,
    actorUserId: fixture.managerA,
    reason: "Hardship agreed by club manager",
  });
  assert.equal(waiver.authorisedBy, fixture.managerA);
  assert.equal(waiver.reason, "Hardship agreed by club manager");
  assert.ok(waiver.createdAt);

  const [assignment] = await db.select().from(feeAssignments).where(eq(feeAssignments.id, assignmentId));
  assert.equal(assignment.amountPaid, 0);
  assert.equal(assignment.status, "pending");
});

test("assigned coach can promote a ready trialist and matches then become visible", async () => {
  const readiness = await getRegistrationReadiness(fixture.childA);
  assert.equal(readiness.ready, true, `expected ready, missing ${readiness.missing.join(",")}`);

  const promoted = await promoteTrialist({
    playerId: fixture.childA,
    actorUserId: fixture.coachA,
  });
  assert.equal(promoted.membershipStatus, "full_member");
  assert.equal(promoted.promotedBy, fixture.coachA);
  assert.ok(promoted.promotedAt);

  const match = await getVisibleEventForUser(fixture.parentA, fixture.matchId);
  assert.equal(match?.id, fixture.matchId);
});

test("publishing a new policy version creates an outstanding re-acceptance action while keeping history and team access", async () => {
  const historyBefore = await getPlayerConsentHistory({
    playerId: fixture.childA,
    actorUserId: fixture.parentA,
  });
  const conduct = historyBefore.policies.find((policy) => policy.title === "Player code of conduct");
  assert.ok(conduct);

  await publishClubPolicyVersion({
    policyId: conduct.id,
    actorUserId: fixture.managerA,
    body: "Play fairly and respect officials.",
  });

  const outstanding = await getOutstandingConsentForParent(fixture.parentA);
  assert.equal(outstanding.some((item) => item.playerId === fixture.childA && item.policyId === conduct.id), true);

  const historyAfter = await getPlayerConsentHistory({
    playerId: fixture.childA,
    actorUserId: fixture.parentA,
  });
  const versions = historyAfter.responses.filter((response) => response.policyId === conduct.id);
  assert.equal(versions.some((response) => response.version === 1 && response.response === "accepted"), true);

  const [registration] = await db.select().from(playerRegistrations).where(eq(playerRegistrations.playerId, fixture.childA));
  assert.equal(registration.membershipStatus, "full_member");
  const match = await getVisibleEventForUser(fixture.parentA, fixture.matchId);
  assert.equal(match?.id, fixture.matchId);
});

test("cross-family and cross-club consent or registration access is rejected", async () => {
  const family = await getPlayerConsentHistory({
    playerId: fixture.childA,
    actorUserId: fixture.parentB,
  }).catch((error) => error);
  assert.equal(family.statusCode, 403);

  const club = await createClubPolicy({
    clubId: fixture.clubA,
    actorUserId: fixture.parentB,
    title: "Should fail",
    body: "Nope",
    required: true,
  }).catch((error) => error);
  assert.equal(club.statusCode, 403);

  const draft = await saveRegistrationDraft({
    playerId: fixture.childA,
    actorUserId: fixture.parentB,
    draft: { firstName: "Hacker" },
  }).catch((error) => error);
  assert.equal(draft.statusCode, 403);
});

test("new registrations default to trialist membership with no trial expiry", async () => {
  const [registration] = await db.select().from(playerRegistrations).where(eq(playerRegistrations.playerId, fixture.childB));
  assert.equal(registration.membershipStatus, "trialist");
  assert.equal(registration.trialExpiresAt, null);
});
