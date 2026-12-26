import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const { clubMemberships, clubs, teams, users } = await import("@shared/schema");
const { startPlayerRegistration } = await import("./registrationService.ts");
const {
  archiveMembershipPackage,
  cancelMembershipSubscription,
  changeMembershipPackage,
  createMembershipBoltOn,
  createMembershipPackage,
  getChildEntitlements,
  getParentMembershipDashboard,
  listClubMembershipSubscriptions,
  listPublishedOffersForPlayer,
  markMembershipScheduleItemOverdue,
  pauseMembershipSubscription,
  previewMembershipSelection,
  publishMembershipBoltOn,
  publishMembershipPackage,
  selectMembershipPackage,
  updateMembershipPackage,
} = await import("./membershipPackageService.ts");

type Fixture = {
  clubA: string;
  clubB: string;
  teamA: string;
  teamB: string;
  parentA: string;
  parentB: string;
  coachA: string;
  managerA: string;
  managerB: string;
  adminA: string;
  childA: string;
  childB: string;
  childAClubB: string;
};

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  coachA: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
  managerB: `user_${randomUUID()}`,
  adminA: `user_${randomUUID()}`,
};

async function insertUser(
  id: string,
  email: string,
  roles: string[],
  clubId: string,
  teamIds: string[] = [],
) {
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
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);
  await insertUser(ids.managerB, `manager-b-${ids.managerB}@example.test`, ["clubManager"], ids.clubB);
  await insertUser(ids.adminA, `admin-a-${ids.adminA}@example.test`, ["admin"], ids.clubA);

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
  const childAClubB = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole B",
    dateOfBirth: new Date("2014-07-22"),
    teamCode: teamBCode,
  });

  return {
    ...ids,
    childA: childA.player.id,
    childB: childB.player.id,
    childAClubB: childAClubB.player.id,
  };
}

const packageDraft = {
  title: "Development",
  description: "Weekly academy training",
  programme: "tidi-soccer-school",
  benefits: [
    { key: "squad_training", label: "Squad training" },
    { key: "match_kit", label: "Match kit" },
  ],
  billingFrequency: "monthly" as const,
  recurringPricePence: 3000,
  initialFeePence: 5000,
  noticePeriodDays: 30,
  allowPause: true,
  allowCancel: true,
  allowChange: true,
};

let fixture: Fixture;

before(async () => {
  fixture = await seed();
});

after(async () => {
  // Unique fixture IDs keep leftover rows isolated between runs.
});

test("authorised club staff can create, edit, and publish a package without code changes", async () => {
  const created = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
  });
  assert.equal(created.status, "draft");
  assert.equal(created.currentVersion, 1);
  assert.equal(created.recurringPricePence, 3000);

  const edited = await updateMembershipPackage({
    actorUserId: fixture.adminA,
    packageId: created.id,
    ...packageDraft,
    title: "Development Plus",
    recurringPricePence: 3500,
  });
  assert.equal(edited.currentVersion, 2);
  assert.equal(edited.title, "Development Plus");
  assert.equal(edited.recurringPricePence, 3500);

  const published = await publishMembershipPackage({
    actorUserId: fixture.managerA,
    packageId: created.id,
  });
  assert.equal(published.status, "published");
  assert.equal(published.title, "Development Plus");
});

test("non-staff and staff from another club cannot manage packages", async () => {
  const parentError = await createMembershipPackage({
    actorUserId: fixture.parentA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Parent package",
  }).catch((caught) => caught);
  assert.equal(parentError.statusCode, 403);

  const coachError = await createMembershipPackage({
    actorUserId: fixture.coachA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Coach package",
  }).catch((caught) => caught);
  assert.equal(coachError.statusCode, 403);

  const otherClubError = await createMembershipPackage({
    actorUserId: fixture.managerB,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Other club package",
  }).catch((caught) => caught);
  assert.equal(otherClubError.statusCode, 403);
});

test("two children under one parent account can hold different packages at different clubs", async () => {
  const clubAPackage = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Club A Standard",
    recurringPricePence: 2500,
    initialFeePence: 1000,
  });
  await publishMembershipPackage({ actorUserId: fixture.managerA, packageId: clubAPackage.id });

  const clubBPackage = await createMembershipPackage({
    actorUserId: fixture.managerB,
    clubId: fixture.clubB,
    ...packageDraft,
    title: "Club B Elite",
    programme: "tidi-futsal",
    recurringPricePence: 4500,
    initialFeePence: 2000,
    benefits: [{ key: "elite_coaching", label: "Elite coaching" }],
  });
  await publishMembershipPackage({ actorUserId: fixture.managerB, packageId: clubBPackage.id });

  const first = await selectMembershipPackage({
    actorUserId: fixture.parentA,
    playerId: fixture.childA,
    packageId: clubAPackage.id,
    boltOnIds: [],
  });
  const second = await selectMembershipPackage({
    actorUserId: fixture.parentA,
    playerId: fixture.childAClubB,
    packageId: clubBPackage.id,
    boltOnIds: [],
  });

  assert.equal(first.playerId, fixture.childA);
  assert.equal(first.clubId, fixture.clubA);
  assert.equal(first.purchasedTitle, "Club A Standard");
  assert.equal(first.purchasedRecurringPricePence, 2500);
  assert.equal(second.playerId, fixture.childAClubB);
  assert.equal(second.clubId, fixture.clubB);
  assert.equal(second.purchasedTitle, "Club B Elite");
  assert.equal(second.purchasedRecurringPricePence, 4500);

  const dashboard = await getParentMembershipDashboard(fixture.parentA);
  const titles = dashboard.children.map((child) => child.subscription?.purchasedTitle).sort();
  assert.deepEqual(titles, ["Club A Standard", "Club B Elite"]);
});

test("purchasing a bolt-on enables only its agreed benefits on server-side entitlement checks", async () => {
  const pkg = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Bolt-on package",
    benefits: [{ key: "squad_training", label: "Squad training" }],
  });
  await publishMembershipPackage({ actorUserId: fixture.managerA, packageId: pkg.id });

  const video = await createMembershipBoltOn({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    packageId: pkg.id,
    title: "Video analysis",
    description: "Match clips",
    entitlementKeys: ["video_analysis"],
    benefits: [{ key: "video_analysis", label: "Video analysis" }],
    billingFrequency: "monthly",
    pricePence: 800,
  });
  await publishMembershipBoltOn({ actorUserId: fixture.managerA, boltOnId: video.id });

  const unused = await createMembershipBoltOn({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    packageId: pkg.id,
    title: "Goalkeeper clinic",
    description: "Specialist sessions",
    entitlementKeys: ["goalkeeper_clinic"],
    benefits: [{ key: "goalkeeper_clinic", label: "Goalkeeper clinic" }],
    billingFrequency: "monthly",
    pricePence: 1200,
  });
  await publishMembershipBoltOn({ actorUserId: fixture.managerA, boltOnId: unused.id });

  const preview = await previewMembershipSelection({
    actorUserId: fixture.parentA,
    playerId: fixture.childA,
    packageId: pkg.id,
    boltOnIds: [video.id],
  });
  assert.equal(preview.initialPaymentPence, packageDraft.initialFeePence);
  assert.equal(preview.schedule.some((item) => item.amountPence === 800), true);

  const parentC = `user_${randomUUID()}`;
  await insertUser(parentC, `parent-c-${parentC}@example.test`, ["parent"], fixture.clubA);
  const team = await db.select().from(teams);
  const teamA = team.find((row) => row.id === fixture.teamA);
  assert.ok(teamA);
  const child = await startPlayerRegistration({
    parentUserId: parentC,
    name: "Casey Bolt",
    dateOfBirth: new Date("2016-09-01"),
    teamCode: teamA!.code,
  });

  await selectMembershipPackage({
    actorUserId: parentC,
    playerId: child.player.id,
    packageId: pkg.id,
    boltOnIds: [video.id],
  });

  const entitlements = await getChildEntitlements({
    actorUserId: parentC,
    playerId: child.player.id,
  });
  assert.equal(entitlements.keys.includes("squad_training"), true);
  assert.equal(entitlements.keys.includes("video_analysis"), true);
  assert.equal(entitlements.keys.includes("goalkeeper_clinic"), false);
  assert.equal(entitlements.keys.includes("match_kit"), false);
});

test("editing a package price or benefits after subscription does not change stored purchased terms", async () => {
  const pkg = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Snapshot Standard",
    recurringPricePence: 3000,
    benefits: [{ key: "squad_training", label: "Squad training" }],
  });
  await publishMembershipPackage({ actorUserId: fixture.managerA, packageId: pkg.id });

  const parentD = `user_${randomUUID()}`;
  await insertUser(parentD, `parent-d-${parentD}@example.test`, ["parent"], fixture.clubA);
  const teamRows = await db.select().from(teams);
  const teamA = teamRows.find((row) => row.id === fixture.teamA);
  const child = await startPlayerRegistration({
    parentUserId: parentD,
    name: "Drew Snapshot",
    dateOfBirth: new Date("2016-10-02"),
    teamCode: teamA!.code,
  });

  const subscription = await selectMembershipPackage({
    actorUserId: parentD,
    playerId: child.player.id,
    packageId: pkg.id,
    boltOnIds: [],
  });
  assert.equal(subscription.purchasedRecurringPricePence, 3000);
  assert.deepEqual(subscription.purchasedBenefits.map((benefit: { key: string }) => benefit.key), ["squad_training"]);

  await updateMembershipPackage({
    actorUserId: fixture.managerA,
    packageId: pkg.id,
    ...packageDraft,
    title: "Snapshot Standard",
    recurringPricePence: 9900,
    benefits: [
      { key: "squad_training", label: "Squad training" },
      { key: "nutrition_plan", label: "Nutrition plan" },
    ],
  });

  const dashboard = await getParentMembershipDashboard(parentD);
  const stored = dashboard.children.find((row) => row.playerId === child.player.id)?.subscription;
  assert.equal(stored?.purchasedRecurringPricePence, 3000);
  assert.deepEqual(stored?.purchasedBenefits.map((benefit: { key: string }) => benefit.key), ["squad_training"]);

  const offers = await listPublishedOffersForPlayer({
    actorUserId: parentD,
    playerId: child.player.id,
  });
  const updatedOffer = offers.packages.find((offer) => offer.id === pkg.id);
  assert.equal(updatedOffer?.recurringPricePence, 9900);
  assert.equal(updatedOffer?.benefits.some((benefit) => benefit.key === "nutrition_plan"), true);
});

test("cross-family and cross-club access is rejected on the server", async () => {
  const offersError = await listPublishedOffersForPlayer({
    actorUserId: fixture.parentB,
    playerId: fixture.childA,
  }).catch((caught) => caught);
  assert.equal(offersError.statusCode, 403);

  const entitlementsError = await getChildEntitlements({
    actorUserId: fixture.parentB,
    playerId: fixture.childA,
  }).catch((caught) => caught);
  assert.equal(entitlementsError.statusCode, 403);

  const selectError = await selectMembershipPackage({
    actorUserId: fixture.parentB,
    playerId: fixture.childA,
    packageId: "missing",
    boltOnIds: [],
  }).catch((caught) => caught);
  assert.equal(selectError.statusCode, 403);

  const staffViewError = await listClubMembershipSubscriptions({
    actorUserId: fixture.managerB,
    clubId: fixture.clubA,
  }).catch((caught) => caught);
  assert.equal(staffViewError.statusCode, 403);

  const parentStaffViewError = await listClubMembershipSubscriptions({
    actorUserId: fixture.parentA,
    clubId: fixture.clubA,
  }).catch((caught) => caught);
  assert.equal(parentStaffViewError.statusCode, 403);
});

test("missed payments never silently alter an existing membership", async () => {
  const pkg = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Missed payment package",
    recurringPricePence: 2200,
  });
  await publishMembershipPackage({ actorUserId: fixture.managerA, packageId: pkg.id });

  const parentE = `user_${randomUUID()}`;
  await insertUser(parentE, `parent-e-${parentE}@example.test`, ["parent"], fixture.clubA);
  const teamRows = await db.select().from(teams);
  const teamA = teamRows.find((row) => row.id === fixture.teamA);
  const child = await startPlayerRegistration({
    parentUserId: parentE,
    name: "Eden Missed",
    dateOfBirth: new Date("2016-11-11"),
    teamCode: teamA!.code,
  });
  const subscription = await selectMembershipPackage({
    actorUserId: parentE,
    playerId: child.player.id,
    packageId: pkg.id,
    boltOnIds: [],
  });
  const pending = subscription.schedule.find((item: { status: string }) => item.status === "pending");
  assert.ok(pending);

  const overdue = await markMembershipScheduleItemOverdue({
    actorUserId: fixture.managerA,
    scheduleItemId: pending!.id,
  });
  assert.equal(overdue.status, "overdue");

  const dashboard = await getParentMembershipDashboard(parentE);
  const stored = dashboard.children.find((row) => row.playerId === child.player.id)?.subscription;
  assert.equal(stored?.status, "active");
  assert.equal(stored?.purchasedRecurringPricePence, 2200);

  const entitlements = await getChildEntitlements({
    actorUserId: parentE,
    playerId: child.player.id,
  });
  assert.equal(entitlements.keys.includes("squad_training"), true);
});

test("parents can pause and cancel using the default lifecycle rules", async () => {
  const pkg = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Lifecycle package",
  });
  await publishMembershipPackage({ actorUserId: fixture.managerA, packageId: pkg.id });

  const parentF = `user_${randomUUID()}`;
  await insertUser(parentF, `parent-f-${parentF}@example.test`, ["parent"], fixture.clubA);
  const teamRows = await db.select().from(teams);
  const teamA = teamRows.find((row) => row.id === fixture.teamA);
  const child = await startPlayerRegistration({
    parentUserId: parentF,
    name: "Fran Life",
    dateOfBirth: new Date("2016-12-01"),
    teamCode: teamA!.code,
  });
  const subscription = await selectMembershipPackage({
    actorUserId: parentF,
    playerId: child.player.id,
    packageId: pkg.id,
    boltOnIds: [],
  });

  const paused = await pauseMembershipSubscription({
    actorUserId: parentF,
    subscriptionId: subscription.id,
  });
  assert.equal(paused.status, "paused");

  const cancelled = await cancelMembershipSubscription({
    actorUserId: parentF,
    subscriptionId: subscription.id,
  });
  assert.equal(cancelled.status, "cancel_pending");
  assert.equal(cancelled.purchasedNoticePeriodDays, 30);
  assert.ok(cancelled.cancelEffectiveAt);
});

test("changing package keeps the previous purchased snapshot in history", async () => {
  const first = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Change From",
    recurringPricePence: 1800,
  });
  const second = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Change To",
    recurringPricePence: 2800,
  });
  await publishMembershipPackage({ actorUserId: fixture.managerA, packageId: first.id });
  await publishMembershipPackage({ actorUserId: fixture.managerA, packageId: second.id });

  const parentG = `user_${randomUUID()}`;
  await insertUser(parentG, `parent-g-${parentG}@example.test`, ["parent"], fixture.clubA);
  const teamRows = await db.select().from(teams);
  const teamA = teamRows.find((row) => row.id === fixture.teamA);
  const child = await startPlayerRegistration({
    parentUserId: parentG,
    name: "Glen Change",
    dateOfBirth: new Date("2016-05-05"),
    teamCode: teamA!.code,
  });
  const original = await selectMembershipPackage({
    actorUserId: parentG,
    playerId: child.player.id,
    packageId: first.id,
    boltOnIds: [],
  });

  const changed = await changeMembershipPackage({
    actorUserId: parentG,
    subscriptionId: original.id,
    packageId: second.id,
    boltOnIds: [],
  });
  assert.equal(changed.purchasedTitle, "Change To");
  assert.equal(changed.purchasedRecurringPricePence, 2800);

  const dashboard = await getParentMembershipDashboard(parentG);
  const current = dashboard.children.find((row) => row.playerId === child.player.id);
  assert.equal(current?.subscription?.purchasedTitle, "Change To");
  assert.equal(current?.history.some((row) => row.purchasedTitle === "Change From" && row.purchasedRecurringPricePence === 1800), true);
});

test("archiving a published package hides it from new offers", async () => {
  const pkg = await createMembershipPackage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    ...packageDraft,
    title: "Archive me",
  });
  await publishMembershipPackage({ actorUserId: fixture.managerA, packageId: pkg.id });
  await archiveMembershipPackage({ actorUserId: fixture.managerA, packageId: pkg.id });

  const offers = await listPublishedOffersForPlayer({
    actorUserId: fixture.parentA,
    playerId: fixture.childA,
  });
  assert.equal(offers.packages.some((offer) => offer.id === pkg.id), false);
});
