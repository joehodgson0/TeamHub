import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const {
  adminExportAudits,
  clubMemberships,
  clubPolicies,
  clubs,
  events,
  feeAssignments,
  fees,
  playerRegistrations,
  players,
  squadNumberAllocations,
  teams,
  users,
} = await import("@shared/schema");
const { getRegistrationReadiness, startPlayerRegistration } = await import("./registrationService.ts");
const { getCurrentSeason } = await import("@shared/season");
const {
  exportAdminReport,
  getAdminDashboard,
} = await import("./adminDashboardService.ts");

const MEDICAL_MARKERS = [
  "Dr Hidden Asthma",
  "07700900999",
  "Penicillin allergy",
  "diagnosed dyslexia",
  "Use inhaler before matches",
];

type Fixture = {
  clubA: string;
  clubB: string;
  teamA1: string;
  teamA2: string;
  teamB: string;
  parentA: string;
  parentB: string;
  coachA: string;
  managerA: string;
  managerB: string;
  financeA: string;
  trialistA: string;
  memberA: string;
  futsalA: string;
  memberB: string;
  feeAssignmentA: string;
  clubWideEventId: string;
  season: string;
  previousSeason: string;
};

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA1: `team_${randomUUID()}`,
  teamA2: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  coachA: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
  managerB: `user_${randomUUID()}`,
  financeA: `user_${randomUUID()}`,
};

async function insertUser(
  id: string,
  email: string,
  roles: string[],
  clubId: string,
  teamIds: string[] = [],
  membershipRoles?: string[],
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
  await db.insert(clubMemberships).values({
    userId: id,
    clubId,
    roles: (membershipRoles ?? roles.filter((role) => role === "coach" || role === "parent" || role === "clubManager")) as any,
  });
}

function previousSeasonLabel(season: string): string {
  const startYear = Number(season.split("/")[0]) - 1;
  return `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}`;
}

async function seed(): Promise<Fixture> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const teamA1Code = `A1${suffix}`;
  const teamA2Code = `A2${suffix}`;
  const teamBCode = `TB${suffix}`;
  const season = getCurrentSeason();
  const previousSeason = previousSeasonLabel(season);

  await db.insert(clubs).values([
    { id: ids.clubA, name: "Club A", code: `CA${suffix}` },
    { id: ids.clubB, name: "Club B", code: `CB${suffix}` },
  ]);
  await db.insert(teams).values([
    { id: ids.teamA1, name: "Academy U10", ageGroup: "U10", code: teamA1Code, clubId: ids.clubA, playerIds: [], programme: "soccer-school" },
    { id: ids.teamA2, name: "Futsal U11", ageGroup: "U11", code: teamA2Code, clubId: ids.clubA, playerIds: [], programme: "futsal" },
    { id: ids.teamB, name: "Club B U10", ageGroup: "U10", code: teamBCode, clubId: ids.clubB, playerIds: [], programme: "soccer-school" },
  ]);

  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.coachA, `coach-a-${ids.coachA}@example.test`, ["coach"], ids.clubA, [ids.teamA1]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);
  await insertUser(ids.managerB, `manager-b-${ids.managerB}@example.test`, ["clubManager"], ids.clubB);
  await insertUser(ids.financeA, `finance-a-${ids.financeA}@example.test`, ["finance"], ids.clubA, [], []);

  const trialist = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: teamA1Code,
  });
  const member = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ben Shaw",
    dateOfBirth: new Date("2015-03-10"),
    teamCode: teamA1Code,
  });
  const futsal = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Cara Dunn",
    dateOfBirth: new Date("2015-08-01"),
    teamCode: teamA2Code,
  });
  const otherClub = await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Drew Ellis",
    dateOfBirth: new Date("2016-01-20"),
    teamCode: teamBCode,
  });

  await db.update(players).set({
    doctorName: "Dr Hidden Asthma",
    doctorPhone: "07700900999",
    additionalRequirements: "Penicillin allergy",
    declaredLearningDisability: "diagnosed dyslexia",
    additionalInformation: "Use inhaler before matches",
    consentMedical: "yes",
  }).where(eq(players.id, trialist.player.id));

  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, member.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, futsal.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "trialist",
    registrationStatus: "ready",
  }).where(eq(playerRegistrations.playerId, trialist.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, otherClub.player.id));

  await db.insert(clubPolicies).values({
    id: `policy_${randomUUID()}`,
    clubId: ids.clubA,
    title: "Club code of conduct",
    required: true,
    currentVersion: 1,
    createdBy: ids.managerA,
  });

  const start = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const clubWideEventId = `event_${randomUUID()}`;
  await db.insert(events).values([
    { id: `event_${randomUUID()}`, type: "training", location: "Pitch 1", startTime: start, endTime: end, teamId: ids.teamA1, clubId: ids.clubA },
    { id: `event_${randomUUID()}`, type: "training", location: "Hall 2", startTime: start, endTime: end, teamId: ids.teamA2, clubId: ids.clubA },
    { id: clubWideEventId, type: "social", name: "Club presentation", location: "Clubhouse", startTime: start, endTime: end, teamId: null, clubId: ids.clubA },
    { id: `event_${randomUUID()}`, type: "match", location: "Pitch 9", startTime: start, endTime: end, teamId: ids.teamB, clubId: ids.clubB, opponent: "Rovers" },
  ]);

  await db.insert(squadNumberAllocations).values([
    {
      id: `sna_${randomUUID()}`,
      clubId: ids.clubA,
      teamId: ids.teamA1,
      playerId: trialist.player.id,
      season,
      number: 9,
      status: "requested",
      requestedBy: ids.parentA,
    },
    {
      id: `sna_${randomUUID()}`,
      clubId: ids.clubA,
      teamId: ids.teamA1,
      playerId: member.player.id,
      season: previousSeason,
      number: 4,
      status: "requested",
      requestedBy: ids.parentA,
    },
    {
      id: `sna_${randomUUID()}`,
      clubId: ids.clubB,
      teamId: ids.teamB,
      playerId: otherClub.player.id,
      season,
      number: 7,
      status: "requested",
      requestedBy: ids.parentB,
    },
  ]);

  const feeId = `fee_${randomUUID()}`;
  const assignmentId = `fa_${randomUUID()}`;
  await db.insert(fees).values({
    id: feeId,
    clubId: ids.clubA,
    name: "Season subscription",
    amount: 1000,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    category: "subscription",
    createdBy: ids.managerA,
  });
  await db.insert(feeAssignments).values({
    id: assignmentId,
    feeId,
    playerId: member.player.id,
    teamId: ids.teamA1,
    status: "partial",
    amountDue: 1000,
    amountPaid: 300,
    season,
  });

  const otherFeeId = `fee_${randomUUID()}`;
  await db.insert(fees).values({
    id: otherFeeId,
    clubId: ids.clubB,
    name: "Club B subscription",
    amount: 2500,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    category: "subscription",
    createdBy: ids.managerB,
  });
  await db.insert(feeAssignments).values({
    id: `fa_${randomUUID()}`,
    feeId: otherFeeId,
    playerId: otherClub.player.id,
    teamId: ids.teamB,
    status: "pending",
    amountDue: 2500,
    amountPaid: 0,
    season,
  });

  return {
    ...ids,
    trialistA: trialist.player.id,
    memberA: member.player.id,
    futsalA: futsal.player.id,
    memberB: otherClub.player.id,
    feeAssignmentA: assignmentId,
    clubWideEventId,
    season,
    previousSeason,
  };
}

let fixture: Fixture;

before(async () => {
  fixture = await seed();
});

after(async () => {
  // Unique IDs keep fixture rows isolated in the local test database.
});

async function sourceTotals(filters: { clubId: string; teamId?: string; programme?: string; season?: string }) {
  const clubTeams = (await db.select().from(teams).where(eq(teams.clubId, filters.clubId)))
    .filter((team) => !filters.teamId || team.id === filters.teamId)
    .filter((team) => !filters.programme || team.programme === filters.programme);
  const teamIds = new Set(clubTeams.map((team) => team.id));
  const clubPlayers = (await db.select().from(players)).filter((player) => teamIds.has(player.teamId));
  const registrations = (await db.select().from(playerRegistrations).where(eq(playerRegistrations.clubId, filters.clubId)))
    .filter((row) => teamIds.has(row.teamId));
  const season = filters.season || getCurrentSeason();
  const pendingSquad = (await db.select().from(squadNumberAllocations).where(and(
    eq(squadNumberAllocations.clubId, filters.clubId),
    eq(squadNumberAllocations.status, "requested"),
    eq(squadNumberAllocations.season, season),
  ))).filter((row) => teamIds.has(row.teamId));
  const seasonStartYear = Number(season.split("/")[0]);
  const seasonStart = new Date(seasonStartYear, 7, 1);
  const seasonEnd = new Date(seasonStartYear + 1, 7, 1);
  const upcoming = (await db.select().from(events)).filter((event) => {
    const inClub = event.clubId === filters.clubId || (event.teamId ? teamIds.has(event.teamId) : false);
    if (!inClub) return false;
    if (filters.teamId && event.teamId && event.teamId !== filters.teamId) return false;
    if (filters.programme && event.teamId && !teamIds.has(event.teamId)) return false;
    if (event.startTime < seasonStart || event.startTime >= seasonEnd) return false;
    return event.startTime.getTime() > Date.now();
  });
  const clubFees = await db.select().from(fees).where(eq(fees.clubId, filters.clubId));
  const feeIds = new Set(clubFees.map((fee) => fee.id));
  const assignments = (await db.select().from(feeAssignments)).filter((assignment) => {
    if (!feeIds.has(assignment.feeId) || !teamIds.has(assignment.teamId)) return false;
    if (assignment.status === "cancelled") return false;
    if (filters.season && assignment.season && assignment.season !== filters.season) return false;
    return true;
  });
  const policies = await db.select().from(clubPolicies).where(eq(clubPolicies.clubId, filters.clubId));
  const requiredPolicies = policies.filter((policy) => policy.required);

  return {
    members: clubPlayers.length,
    activeTeams: clubTeams.length,
    trialists: registrations.filter((row) => row.membershipStatus === "trialist").length,
    fullMembers: registrations.filter((row) => row.membershipStatus === "full_member").length,
    readyForPromotion: (await Promise.all(registrations
      .filter((row) => row.membershipStatus === "trialist")
      .map(async (row) => (await getRegistrationReadiness(row.playerId)).ready))).filter(Boolean).length,
    outstandingPolicyReacceptances: requiredPolicies.length === 0 ? 0 : clubPlayers.length,
    pendingSquadNumberRequests: pendingSquad.length,
    upcomingEvents: upcoming.length,
    feeAmountDuePence: assignments.reduce((sum, row) => sum + row.amountDue, 0),
    feeAmountPaidPence: assignments.reduce((sum, row) => sum + row.amountPaid, 0),
    feeOutstandingPence: assignments.reduce((sum, row) => sum + (row.amountDue - row.amountPaid), 0),
    kitOrdersPaid: 0,
    kitOrdersAwaitingFulfilment: 0,
    kitAmountPaidPence: 0,
  };
}

function csvContainsMedical(csv: string): boolean {
  return MEDICAL_MARKERS.some((marker) => csv.includes(marker))
    || /doctor(Name|Phone|Address)|additionalRequirements|declaredLearningDisability|emergencyContacts|consentMedical/i.test(csv);
}

test("dashboard totals agree with underlying records across club, team, programme, and season filters", async () => {
  const unfiltered = await getAdminDashboard({ actorUserId: fixture.managerA, clubId: fixture.clubA });
  assert.deepEqual(unfiltered.totals, await sourceTotals({ clubId: fixture.clubA, season: fixture.season }));

  const teamFiltered = await getAdminDashboard({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    teamId: fixture.teamA1,
  });
  assert.deepEqual(teamFiltered.totals, await sourceTotals({
    clubId: fixture.clubA,
    teamId: fixture.teamA1,
    season: fixture.season,
  }));
  assert.equal(teamFiltered.totals.members, 2);
  assert.equal(teamFiltered.totals.activeTeams, 1);

  const programmeFiltered = await getAdminDashboard({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    programme: "futsal",
  });
  assert.deepEqual(programmeFiltered.totals, await sourceTotals({
    clubId: fixture.clubA,
    programme: "futsal",
    season: fixture.season,
  }));
  assert.equal(programmeFiltered.totals.members, 1);
  assert.equal(programmeFiltered.totals.trialists, 0);

  const previousSeason = await getAdminDashboard({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    season: fixture.previousSeason,
  });
  assert.equal(previousSeason.totals.pendingSquadNumberRequests, 1);
  assert.equal(previousSeason.filters.season, fixture.previousSeason);
  assert.equal(
    previousSeason.totals.pendingSquadNumberRequests,
    (await sourceTotals({ clubId: fixture.clubA, season: fixture.previousSeason })).pendingSquadNumberRequests,
  );
});

test("a club administrator or club manager cannot view or export another club's members", async () => {
  await assert.rejects(
    () => getAdminDashboard({ actorUserId: fixture.managerA, clubId: fixture.clubB }),
    (error: any) => error?.statusCode === 403,
  );
  await assert.rejects(
    () => exportAdminReport({
      actorUserId: fixture.managerA,
      clubId: fixture.clubB,
      reportType: "members",
    }),
    (error: any) => error?.statusCode === 403,
  );
  await assert.rejects(
    () => getAdminDashboard({ actorUserId: fixture.managerB, clubId: fixture.clubA }),
    (error: any) => error?.statusCode === 403,
  );

  const ownExport = await exportAdminReport({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    reportType: "members",
  });
  assert.match(ownExport.csv, /Ava Cole/);
  assert.doesNotMatch(ownExport.csv, /Drew Ellis/);
});

test("finance-only access and general non-medical exports do not reveal medical or welfare details", async () => {
  const financeDashboard = await getAdminDashboard({
    actorUserId: fixture.financeA,
    clubId: fixture.clubA,
  });
  const financeJson = JSON.stringify(financeDashboard);
  for (const marker of MEDICAL_MARKERS) {
    assert.equal(financeJson.includes(marker), false);
  }
  assert.equal(financeDashboard.totals.feeOutstandingPence, 700);
  assert.equal(financeDashboard.fieldScope, "finance");

  const financeMembers = await exportAdminReport({
    actorUserId: fixture.financeA,
    clubId: fixture.clubA,
    reportType: "members",
    fieldScope: "finance",
  });
  assert.equal(csvContainsMedical(financeMembers.csv), false);

  const financeFees = await exportAdminReport({
    actorUserId: fixture.financeA,
    clubId: fixture.clubA,
    reportType: "fees",
  });
  assert.equal(csvContainsMedical(financeFees.csv), false);
  assert.match(financeFees.csv, /700/);

  const generalMembers = await exportAdminReport({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    reportType: "members",
    fieldScope: "general",
  });
  assert.equal(csvContainsMedical(generalMembers.csv), false);
  assert.match(generalMembers.csv, /Ava Cole/);

  await assert.rejects(
    () => exportAdminReport({
      actorUserId: fixture.financeA,
      clubId: fixture.clubA,
      reportType: "members",
      fieldScope: "welfare",
    }),
    (error: any) => error?.statusCode === 403,
  );
});

test("work-queue links carry the exact registration, policy, fee, and event records", async () => {
  const dashboard = await getAdminDashboard({ actorUserId: fixture.managerA, clubId: fixture.clubA });
  const registration = dashboard.queues.registrations.find((row) => row.playerId === fixture.trialistA);
  assert.ok(registration);
  assert.equal(registration.href, `/registration/${fixture.trialistA}`);

  const policy = dashboard.queues.policies.find((row) => row.playerId === fixture.trialistA);
  assert.ok(policy);
  assert.equal(policy.href, `/policies?playerId=${encodeURIComponent(fixture.trialistA)}&clubId=${encodeURIComponent(fixture.clubA)}`);

  const coachDashboard = await getAdminDashboard({ actorUserId: fixture.coachA, clubId: fixture.clubA });
  const coachPolicy = coachDashboard.queues.policies.find((row) => row.playerId === fixture.trialistA);
  assert.ok(coachPolicy);
  assert.equal(coachPolicy.href, `/registration/${fixture.trialistA}`);

  const fee = dashboard.queues.fees.find((row) => row.assignmentId === fixture.feeAssignmentA);
  assert.ok(fee);
  assert.equal(
    fee.href,
    `/fees?assignmentId=${encodeURIComponent(fixture.feeAssignmentA)}&playerId=${encodeURIComponent(fixture.memberA)}`,
  );

  const event = dashboard.queues.events.find((row) => row.eventId === fixture.clubWideEventId);
  assert.ok(event);
  assert.equal(event.href, `/events?eventId=${encodeURIComponent(fixture.clubWideEventId)}`);
});

test("a programme filter keeps club-wide events in the upcoming queue", async () => {
  const dashboard = await getAdminDashboard({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    programme: "futsal",
  });
  assert.equal(dashboard.queues.events.some((row) => row.eventId === fixture.clubWideEventId), true);
  assert.equal(dashboard.totals.upcomingEvents, dashboard.queues.events.length);
});

test("a coach cannot view club fee totals or export fee records", async () => {
  const dashboard = await getAdminDashboard({ actorUserId: fixture.coachA, clubId: fixture.clubA });
  assert.equal(dashboard.permissions.canViewFinance, false);
  assert.equal(dashboard.totals.feeOutstandingPence, 0);
  assert.equal(dashboard.queues.fees.length, 0);
  await assert.rejects(
    () => exportAdminReport({
      actorUserId: fixture.coachA,
      clubId: fixture.clubA,
      reportType: "fees",
    }),
    (error: any) => error?.statusCode === 403,
  );
});

test("finance staff see fee queues and not registration or policy work they cannot action", async () => {
  const dashboard = await getAdminDashboard({ actorUserId: fixture.financeA, clubId: fixture.clubA });
  assert.equal(dashboard.permissions.canViewFinance, true);
  assert.equal(dashboard.queues.fees.some((row) => row.assignmentId === fixture.feeAssignmentA), true);
  assert.equal(dashboard.queues.registrations.length, 0);
  assert.equal(dashboard.queues.policies.length, 0);
  assert.equal(dashboard.queues.squadNumbers.length, 0);
});

test("corrected source records appear in subsequent dashboard summaries and exported reports", async () => {
  await db.update(players).set({ name: "Ava Cole-Reed" }).where(eq(players.id, fixture.trialistA));
  await db.update(feeAssignments).set({ amountPaid: 1000, status: "paid" }).where(eq(feeAssignments.id, fixture.feeAssignmentA));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, fixture.trialistA));

  const dashboard = await getAdminDashboard({ actorUserId: fixture.managerA, clubId: fixture.clubA, teamId: fixture.teamA1 });
  assert.equal(dashboard.totals.trialists, 0);
  assert.equal(dashboard.totals.fullMembers, 2);
  assert.equal(dashboard.totals.readyForPromotion, 0);
  assert.equal(
    dashboard.totals.readyForPromotion,
    (await sourceTotals({ clubId: fixture.clubA, teamId: fixture.teamA1, season: fixture.season })).readyForPromotion,
  );
  assert.equal(dashboard.totals.feeOutstandingPence, 0);
  assert.equal(dashboard.totals.feeAmountPaidPence, 1000);

  const membersCsv = await exportAdminReport({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    teamId: fixture.teamA1,
    reportType: "members",
  });
  assert.match(membersCsv.csv, /Ava Cole-Reed/);
  assert.doesNotMatch(membersCsv.csv, /Ava Cole,/);

  const feesCsv = await exportAdminReport({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    teamId: fixture.teamA1,
    reportType: "fees",
  });
  assert.match(feesCsv.csv, /1000/);
  assert.match(feesCsv.csv, /paid/);
});

test("privileged exports are recorded in the audit log without storing sensitive payloads", async () => {
  const exported = await exportAdminReport({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    teamId: fixture.teamA1,
    programme: "soccer-school",
    season: fixture.season,
    reportType: "registrations",
    fieldScope: "general",
  });

  assert.match(exported.csv, /# generatedAt:/);
  assert.match(exported.csv, /# clubId:/);
  assert.match(exported.csv, /# teamId:/);
  assert.match(exported.csv, /# programme: soccer-school/);
  assert.match(exported.csv, /# season:/);
  assert.match(exported.csv, /# rowCount:/);

  const [audit] = await db.select().from(adminExportAudits).where(eq(adminExportAudits.id, exported.auditId));
  assert.ok(audit);
  assert.equal(audit.actorUserId, fixture.managerA);
  assert.equal(audit.clubId, fixture.clubA);
  assert.equal(audit.reportType, "registrations");
  assert.equal(audit.fieldScope, "general");
  assert.equal(audit.rowCount, exported.rowCount);
  assert.equal(audit.filters.teamId, fixture.teamA1);
  assert.equal(audit.filters.programme, "soccer-school");
  assert.equal(audit.filters.season, fixture.season);
  const payload = JSON.stringify(audit);
  for (const marker of MEDICAL_MARKERS) {
    assert.equal(payload.includes(marker), false);
  }
  assert.equal(payload.includes("Ava Cole"), false);
});

test("parents cannot open the administration dashboard or export club reports", async () => {
  await assert.rejects(
    () => getAdminDashboard({ actorUserId: fixture.parentA, clubId: fixture.clubA }),
    (error: any) => error?.statusCode === 403,
  );
  await assert.rejects(
    () => exportAdminReport({
      actorUserId: fixture.parentA,
      clubId: fixture.clubA,
      reportType: "fees",
    }),
    (error: any) => error?.statusCode === 403,
  );
});
