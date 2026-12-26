import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const { clubMemberships, clubs, teams, users } = await import("@shared/schema");
const { startPlayerRegistration, getRegistrationReadiness, getClubRegistrationReadiness } = await import("./registrationService.ts");
const {
  createMembershipPackage,
  publishMembershipPackage,
  selectMembershipPackage,
} = await import("./membershipPackageService.ts");
const { listClubPolicies, createClubPolicy } = await import("./consentService.ts");

const ids = {
  clubA: `club_${randomUUID()}`,
  teamA: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  coachA: `user_${randomUUID()}`,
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
  const membershipRoles = roles.filter((role) => role === "coach" || role === "parent" || role === "clubManager");
  if (membershipRoles.length > 0) {
    await db.insert(clubMemberships).values({
      userId: id,
      clubId,
      roles: membershipRoles as any,
    });
  }
}

let childA = "";
let childB = "";

before(async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  await db.insert(clubs).values({ id: ids.clubA, name: "Club A", code: `CA${suffix}` });
  await db.insert(teams).values([
    { id: ids.teamA, name: "Team A", ageGroup: "U10", code: `TA${suffix}`, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamB, name: "Team B", ageGroup: "U11", code: `TB${suffix}`, clubId: ids.clubA, playerIds: [] },
  ]);
  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.coachA, `coach-a-${ids.coachA}@example.test`, ["coach"], ids.clubA, [ids.teamA]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);

  const first = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: `TA${suffix}`,
  });
  const second = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ben Cole",
    dateOfBirth: new Date("2015-03-10"),
    teamCode: `TB${suffix}`,
  });
  childA = first.player.id;
  childB = second.player.id;
});

after(async () => {
  // Unique fixture IDs are left in the local test database.
});

test("a confirmed membership package sets the registration payment schedule without legacy fees", async () => {
  const before = await getRegistrationReadiness(childA);
  assert.equal(before.checks.paymentSchedule, false);
  assert.equal(before.payment.source, "none");

  const pkg = await createMembershipPackage({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    title: "Soccer School",
    description: "Weekly training",
    benefits: [{ key: "squad_training", label: "Squad training" }],
    billingFrequency: "monthly",
    recurringPricePence: 3000,
    initialFeePence: 5000,
  });
  await publishMembershipPackage({ actorUserId: ids.managerA, packageId: pkg.id });
  const subscription = await selectMembershipPackage({
    actorUserId: ids.parentA,
    playerId: childA,
    packageId: pkg.id,
    boltOnIds: [],
  });

  const afterConfirm = await getRegistrationReadiness(childA);
  assert.equal(afterConfirm.payment.source, "membership");
  assert.equal(afterConfirm.payment.packageTitle, "Soccer School");
  assert.equal(afterConfirm.checks.paymentSchedule, true);
  assert.equal(afterConfirm.missing.includes("payment_schedule"), false);
  assert.equal(afterConfirm.checks.initialPaymentOrWaiver, false);
  assert.equal(afterConfirm.payment.pendingBalancePence, subscription.pendingBalancePence);
  assert.ok(afterConfirm.payment.schedule.length > 6);
});

test("club managers can list readiness across every club team while coaches cannot", async () => {
  const rows = await getClubRegistrationReadiness(ids.clubA, ids.managerA);
  const names = rows.map((row) => row.playerName).sort();
  assert.deepEqual(names, ["Ava Cole", "Ben Cole"]);
  assert.equal(rows.some((row) => row.teamId === ids.teamB && row.playerName === "Ben Cole"), true);

  const coachDenied = await getClubRegistrationReadiness(ids.clubA, ids.coachA).catch((error) => error);
  assert.equal(coachDenied.statusCode, 403);
});

test("listing club policies returns only that club's versions", async () => {
  await createClubPolicy({
    clubId: ids.clubA,
    actorUserId: ids.managerA,
    title: "Code of conduct",
    body: "Play fairly.",
    required: true,
  });
  const policies = await listClubPolicies(ids.clubA, ids.managerA);
  assert.equal(policies.length >= 1, true);
  assert.equal(policies.every((policy) => policy.clubId === ids.clubA), true);
  assert.equal(policies[0].versions.every((version) => version.policyId === policies.find((policy) => policy.id === version.policyId)?.id), true);
});
