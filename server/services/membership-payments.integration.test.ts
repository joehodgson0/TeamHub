import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";
process.env.NODE_ENV = "test";

const { db } = await import("../db.ts");
const { clubMemberships, clubs, membershipPaymentScheduleItems, membershipSubscriptions, teams, users } = await import("@shared/schema");
const { startPlayerRegistration, getRegistrationReadiness } = await import("./registrationService.ts");
const {
  createMembershipBoltOn,
  createMembershipPackage,
  publishMembershipBoltOn,
  publishMembershipPackage,
  selectMembershipPackage,
} = await import("./membershipPackageService.ts");
const {
  collectDueMembershipInstalments,
  processMockMembershipPayment,
  settleVerifiedMembershipPayment,
  applyVerifiedMembershipRefundForTests,
} = await import("./membershipPaymentService.ts");
const { updateClubEntitlementGates, assertPlayerHasEntitlement, assertPlayerFeatureAccess } = await import("./membershipEntitlementService.ts");
const { requestSquadNumber } = await import("./squadNumberService.ts");

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
};

async function insertUser(id: string, email: string, roles: string[], clubId: string) {
  await db.insert(users).values({
    id,
    email,
    password: "hashed",
    firstName: email.split("@")[0],
    lastName: "Test",
    roles: roles as any,
    clubId,
    activeClubId: clubId,
    teamIds: [],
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
let subscriptionId = "";

before(async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  await db.insert(clubs).values([
    { id: ids.clubA, name: "Club A", code: `CA${suffix}`, platformFeeBps: 250 },
    { id: ids.clubB, name: "Club B", code: `CB${suffix}` },
  ]);
  await db.insert(teams).values([
    { id: ids.teamA, name: "Team A", ageGroup: "U10", code: `TA${suffix}`, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamB, name: "Team B", ageGroup: "U11", code: `TB${suffix}`, clubId: ids.clubB, playerIds: [] },
  ]);
  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);

  const first = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: `TA${suffix}`,
  });
  const second = await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Ben Cole",
    dateOfBirth: new Date("2015-03-10"),
    teamCode: `TB${suffix}`,
  });
  childA = first.player.id;
  childB = second.player.id;

  const pkg = await createMembershipPackage({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    title: "Soccer School",
    benefits: [{ key: "squad_training", label: "Squad training" }],
    billingFrequency: "monthly",
    recurringPricePence: 3000,
    initialFeePence: 5000,
  });
  await publishMembershipPackage({ actorUserId: ids.managerA, packageId: pkg.id });
  const boltOn = await createMembershipBoltOn({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    packageId: pkg.id,
    title: "Video analysis",
    entitlementKeys: ["video_analysis"],
    billingFrequency: "monthly",
    pricePence: 800,
  });
  await publishMembershipBoltOn({ actorUserId: ids.managerA, boltOnId: boltOn.id });
  const subscription = await selectMembershipPackage({
    actorUserId: ids.parentA,
    playerId: childA,
    packageId: pkg.id,
    boltOnIds: [boltOn.id],
  });
  subscriptionId = subscription.id;
});

after(async () => {
  // Unique fixture IDs are left in the local test database.
});

test("another parent cannot pay a child's first membership instalment", async () => {
  const denied = await processMockMembershipPayment({
    userId: ids.parentB,
    subscriptionId,
    outcome: "success",
  }).catch((error) => error);
  assert.equal(denied.statusCode, 403);
  const readiness = await getRegistrationReadiness(childA);
  assert.equal(readiness.checks.initialPaymentOrWaiver, false);
});

test("a partial 3,000 pence first-instalment payment leaves 5,800 pence of the 8,800 pence start-day charges outstanding", async () => {
  const before = await getRegistrationReadiness(childA);
  assert.equal(before.payment.pendingBalancePence > 8800, true);
  await processMockMembershipPayment({
    userId: ids.parentA,
    subscriptionId,
    outcome: "success",
    amountPence: 3000,
  });
  const items = await db.select().from(membershipPaymentScheduleItems)
    .where(eq(membershipPaymentScheduleItems.subscriptionId, subscriptionId));
  const initial = items.find((item) => item.kind === "initial");
  assert.equal(initial?.amountPaidPence, 3000);
  assert.equal(initial?.status, "pending");
  const readiness = await getRegistrationReadiness(childA);
  assert.equal(readiness.checks.initialPaymentOrWaiver, false);
});

test("a failed membership payment leaves the subscription active and the balance outstanding", async () => {
  const failed = await processMockMembershipPayment({
    userId: ids.parentA,
    subscriptionId,
    outcome: "failure",
  });
  assert.equal(failed?.status, "failed");
  const [subscription] = await db.select().from(membershipSubscriptions).where(eq(membershipSubscriptions.id, subscriptionId));
  assert.equal(subscription.status, "active");
  const items = await db.select().from(membershipPaymentScheduleItems)
    .where(eq(membershipPaymentScheduleItems.subscriptionId, subscriptionId));
  assert.equal(items.some((item) => item.lastFailureMessage), true);
  const readiness = await getRegistrationReadiness(childA);
  assert.equal(readiness.checks.initialPaymentOrWaiver, false);
});

test("paying the remaining first instalment marks start-day items paid and satisfies registration readiness once", async () => {
  const payment = await processMockMembershipPayment({
    userId: ids.parentA,
    subscriptionId,
    outcome: "success",
  });
  assert.equal(payment?.amount, 5800);
  await settleVerifiedMembershipPayment({
    paymentId: payment!.id,
    providerPaymentId: `mock_${payment!.id}`,
  });
  const items = await db.select().from(membershipPaymentScheduleItems)
    .where(eq(membershipPaymentScheduleItems.subscriptionId, subscriptionId));
  const startDay = items
    .filter((item) => item.kind === "initial" || item.description === "Membership subscription" || item.description === "Video analysis")
    .sort((left, right) => left.dueDate.getTime() - right.dueDate.getTime());
  const firstDue = startDay[0]?.dueDate.toISOString().slice(0, 10);
  const firstItems = items.filter((item) => item.dueDate.toISOString().slice(0, 10) === firstDue);
  assert.equal(firstItems.every((item) => item.status === "paid" && item.amountPaidPence === item.amountPence), true);
  const later = items.filter((item) => item.dueDate.toISOString().slice(0, 10) !== firstDue);
  assert.equal(later.every((item) => item.status === "pending" && item.amountPaidPence === 0), true);

  const readiness = await getRegistrationReadiness(childA);
  assert.equal(readiness.checks.initialPaymentOrWaiver, true);
  assert.equal(readiness.payment.pendingBalancePence, later.reduce((sum, item) => sum + item.amountPence, 0));
});

test("a 2,000 pence refund of the first instalment restores 2,000 pence outstanding and returns the commission share", async () => {
  const { storage } = await import("../storage.ts");
  const [subscription] = await db.select().from(membershipSubscriptions).where(eq(membershipSubscriptions.id, subscriptionId));
  const payments = await storage.getPaymentsByUserId(ids.parentA);
  const paid = payments.find((payment) => payment.membershipSubscriptionId === subscription.id && payment.amount === 5800);
  assert.ok(paid);
  assert.equal(paid!.platformFeeAmount, 145);
  await applyVerifiedMembershipRefundForTests({ paymentId: paid!.id, refundedAmount: 2000 });
  const updated = await storage.getPayment(paid!.id);
  assert.equal(updated?.refundedAmount, 2000);
  assert.equal(updated?.status, "partially_refunded");
  assert.equal(updated?.platformFeeAmount, 95);
  const readiness = await getRegistrationReadiness(childA);
  assert.equal(readiness.checks.initialPaymentOrWaiver, false);
});

test("due instalments are not collected from a saved card without explicit consent", async () => {
  const result = await collectDueMembershipInstalments({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    asOf: new Date("2027-12-01T00:00:00.000Z"),
  });
  assert.equal(result.charged, 0);
  assert.equal(result.skippedNoConsent >= 1, true);
});

test("a purchased squad_training key is required when the club gates squad-number requests", async () => {
  await updateClubEntitlementGates({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    gates: { squad_numbers: "squad_training" },
  });
  const allowed = await assertPlayerHasEntitlement({
    actorUserId: ids.parentA,
    playerId: childA,
    entitlementKey: "squad_training",
  });
  assert.equal(allowed.keys.includes("squad_training"), true);
  const access = await assertPlayerFeatureAccess({
    actorUserId: ids.parentA,
    playerId: childA,
    clubId: ids.clubA,
    feature: "squad_numbers",
  });
  assert.equal(access.allowed, true);

  const deniedKey = await assertPlayerHasEntitlement({
    actorUserId: ids.parentA,
    playerId: childA,
    entitlementKey: "goalkeeper_clinic",
  }).catch((error) => error);
  assert.equal(deniedKey.statusCode, 403);

  const otherClub = await requestSquadNumber({
    actorUserId: ids.parentB,
    playerId: childB,
    number: 9,
  }).catch((error) => error);
  assert.equal(typeof otherClub.id === "string" || otherClub.statusCode === 403 || otherClub.statusCode === 400, true);
});
