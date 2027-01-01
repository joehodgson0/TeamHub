import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const {
  clubMemberships,
  clubs,
  staffRoleAudits,
  teams,
  users,
} = await import("@shared/schema");
const { startPlayerRegistration, saveRegistrationDraft, getRegistrationForActor } = await import("./registrationService.ts");
const { exportAdminReport, getAdminDashboard } = await import("./adminDashboardService.ts");
const { assignStaffRole, listClubStaff, removeStaffRole } = await import("./staffRoleService.ts");
const { storage } = await import("../storage.ts");
const { roleSelectionSchema } = await import("@shared/schema");

const MEDICAL = {
  doctorName: "Dr Hidden Asthma",
  doctorPhone: "07700900999",
  additionalInformation: "Use inhaler before matches",
  streetAddress1: "14 Hidden Lane",
  postCode: "BR1 1AA",
  emergencyContacts: [{ firstName: "Sam", lastName: "Cole", mobilePhone: "07700900123" }],
};

type Fixture = {
  clubA: string;
  clubB: string;
  teamA1: string;
  teamA2: string;
  teamB: string;
  parentA: string;
  coachA: string;
  managerA: string;
  managerB: string;
  secretaryCandidate: string;
  welfareCandidate: string;
  coachCandidate: string;
  playerA1: string;
  playerA2: string;
  playerB: string;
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
  secretaryCandidate: `user_${randomUUID()}`,
  welfareCandidate: `user_${randomUUID()}`,
  coachCandidate: `user_${randomUUID()}`,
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
    roles: (membershipRoles ?? roles.filter((role) => role !== "admin")) as any,
  });
}

async function seed(): Promise<Fixture> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const teamA1Code = `A1${suffix}`;
  const teamA2Code = `A2${suffix}`;
  const teamBCode = `TB${suffix}`;

  await db.insert(clubs).values([
    { id: ids.clubA, name: "Club A", code: `CA${suffix}` },
    { id: ids.clubB, name: "Club B", code: `CB${suffix}` },
  ]);
  await db.insert(teams).values([
    { id: ids.teamA1, name: "Academy U10", ageGroup: "U10", code: teamA1Code, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamA2, name: "Futsal U11", ageGroup: "U11", code: teamA2Code, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamB, name: "Club B U10", ageGroup: "U10", code: teamBCode, clubId: ids.clubB, playerIds: [] },
  ]);

  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA, [], ["parent"]);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB, [], ["parent"]);
  await insertUser(ids.coachA, `coach-a-${ids.coachA}@example.test`, ["coach"], ids.clubA, [ids.teamA1], ["coach"]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA, [], ["clubManager"]);
  await insertUser(ids.managerB, `manager-b-${ids.managerB}@example.test`, ["clubManager"], ids.clubB, [], ["clubManager"]);
  await insertUser(ids.secretaryCandidate, `secretary-${ids.secretaryCandidate}@example.test`, ["parent"], ids.clubA, [], ["parent"]);
  await insertUser(ids.welfareCandidate, `welfare-${ids.welfareCandidate}@example.test`, ["parent"], ids.clubA, [], ["parent"]);
  await insertUser(ids.coachCandidate, `coach-candidate-${ids.coachCandidate}@example.test`, ["parent"], ids.clubA, [], ["parent"]);

  const playerA1 = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: teamA1Code,
  });
  const playerA2 = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ben Shaw",
    dateOfBirth: new Date("2015-03-10"),
    teamCode: teamA2Code,
  });
  const playerB = await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Other Club Child",
    dateOfBirth: new Date("2016-01-01"),
    teamCode: teamBCode,
  });

  await saveRegistrationDraft({
    playerId: playerA1.player.id,
    actorUserId: ids.parentA,
    draft: MEDICAL,
  });
  await saveRegistrationDraft({
    playerId: playerA2.player.id,
    actorUserId: ids.parentA,
    draft: { doctorName: "Dr Other Team", additionalInformation: "Second team medical" },
  });

  return {
    clubA: ids.clubA,
    clubB: ids.clubB,
    teamA1: ids.teamA1,
    teamA2: ids.teamA2,
    teamB: ids.teamB,
    parentA: ids.parentA,
    coachA: ids.coachA,
    managerA: ids.managerA,
    managerB: ids.managerB,
    secretaryCandidate: ids.secretaryCandidate,
    welfareCandidate: ids.welfareCandidate,
    coachCandidate: ids.coachCandidate,
    playerA1: playerA1.player.id,
    playerA2: playerA2.player.id,
    playerB: playerB.player.id,
  };
}

let fixture: Fixture;

before(async () => {
  fixture = await seed();
});

after(async () => {
  await db.delete(staffRoleAudits).where(eq(staffRoleAudits.clubId, fixture.clubA));
  await db.delete(staffRoleAudits).where(eq(staffRoleAudits.clubId, fixture.clubB));
});

test("ordinary onboarding cannot select admin, club manager or welfare officer", () => {
  assert.equal(roleSelectionSchema.safeParse({ roles: ["admin"] }).success, false);
  assert.equal(roleSelectionSchema.safeParse({ roles: ["clubManager"] }).success, false);
  assert.equal(roleSelectionSchema.safeParse({ roles: ["welfareOfficer"] }).success, false);
  assert.equal(roleSelectionSchema.safeParse({ roles: ["coach", "parent"] }).success, true);
});

test("a club manager can assign a welfare officer and secretary in their club and the audit records the actor and role", async () => {
  const welfare = await assignStaffRole({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    userId: fixture.welfareCandidate,
    role: "welfareOfficer",
  });
  const secretary = await assignStaffRole({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    userId: fixture.secretaryCandidate,
    role: "secretary",
  });
  assert.equal(welfare.roles.includes("welfareOfficer"), true);
  assert.equal(secretary.roles.includes("secretary"), true);

  const audits = await db.select().from(staffRoleAudits).where(eq(staffRoleAudits.clubId, fixture.clubA));
  const welfareAudit = audits.find((row) => row.targetUserId === fixture.welfareCandidate && row.role === "welfareOfficer");
  assert.equal(welfareAudit?.actorUserId, fixture.managerA);
  assert.equal(welfareAudit?.action, "assign");
  assert.equal(JSON.stringify(welfareAudit).includes("Dr Hidden Asthma"), false);
});

test("a club manager cannot grant a staff role to themselves", async () => {
  await assert.rejects(
    () => assignStaffRole({
      actorUserId: fixture.managerA,
      clubId: fixture.clubA,
      userId: fixture.managerA,
      role: "welfareOfficer",
    }),
    (error: any) => error.statusCode === 403,
  );
  const manager = await storage.getUser(fixture.managerA);
  assert.equal(manager?.clubMemberships?.find((row) => row.clubId === fixture.clubA)?.roles.includes("welfareOfficer"), false);
});

test("a coach and a manager from another club cannot assign staff roles", async () => {
  await assert.rejects(
    () => assignStaffRole({
      actorUserId: fixture.coachA,
      clubId: fixture.clubA,
      userId: fixture.secretaryCandidate,
      role: "secretary",
    }),
    (error: any) => error.statusCode === 403,
  );
  await assert.rejects(
    () => listClubStaff(fixture.clubA, fixture.managerB),
    (error: any) => error.statusCode === 403,
  );
  await assert.rejects(
    () => assignStaffRole({
      actorUserId: fixture.managerB,
      clubId: fixture.clubA,
      userId: fixture.secretaryCandidate,
      role: "secretary",
    }),
    (error: any) => error.statusCode === 403,
  );
});

test("staff management rejects director and head coach because those roles are gone", async () => {
  await assert.rejects(
    () => assignStaffRole({
      actorUserId: fixture.managerA,
      clubId: fixture.clubA,
      userId: fixture.coachCandidate,
      role: "headCoach",
    }),
    (error: any) => error.statusCode === 400,
  );
  await assert.rejects(
    () => assignStaffRole({
      actorUserId: fixture.managerA,
      clubId: fixture.clubA,
      userId: fixture.coachCandidate,
      role: "director",
    }),
    (error: any) => error.statusCode === 400,
  );
  const candidate = await storage.getUser(fixture.coachCandidate);
  assert.equal(candidate?.clubMemberships?.find((row) => row.clubId === fixture.clubA)?.roles.includes("coach"), false);
});

test("a club manager can assign one coach to two club teams and the coach cannot open an unassigned team", async () => {
  const assigned = await assignStaffRole({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    userId: fixture.coachCandidate,
    role: "coach",
    teamIds: [fixture.teamA1, fixture.teamA2],
  });
  assert.equal(assigned.roles.includes("coach"), true);
  assert.deepEqual([...assigned.teamIds].sort(), [fixture.teamA1, fixture.teamA2].sort());

  const coach = await storage.getUser(fixture.coachCandidate);
  assert.deepEqual([...(coach?.teamIds || [])].sort(), [fixture.teamA1, fixture.teamA2].sort());

  const firstTeam = await getRegistrationForActor(fixture.playerA1, fixture.coachCandidate);
  const secondTeam = await getRegistrationForActor(fixture.playerA2, fixture.coachCandidate);
  assert.equal(firstTeam.player.name, "Ava Cole");
  assert.equal(secondTeam.player.name, "Ben Shaw");
  assert.deepEqual((firstTeam.player as any).emergencyContacts, MEDICAL.emergencyContacts);
  assert.equal(Object.hasOwn(firstTeam.player, "doctorName"), false);
  assert.equal(Object.hasOwn(secondTeam.player, "doctorName"), false);

  await assert.rejects(
    () => getRegistrationForActor(fixture.playerB, fixture.coachCandidate),
    (error: any) => error.statusCode === 403,
  );

  const audits = await db.select().from(staffRoleAudits).where(eq(staffRoleAudits.targetUserId, fixture.coachCandidate));
  const assignedTeams = audits
    .filter((row) => row.action === "assign" && row.role === "coach" && row.actorUserId === fixture.managerA)
    .map((row) => row.teamId)
    .sort();
  assert.deepEqual(assignedTeams, [fixture.teamA1, fixture.teamA2].sort());
});

test("a coach assigned to one team cannot see a second team in the same club", async () => {
  const assigned = await getRegistrationForActor(fixture.playerA1, fixture.coachA);
  assert.deepEqual((assigned.player as any).emergencyContacts, MEDICAL.emergencyContacts);
  assert.equal(Object.hasOwn(assigned.player, "doctorName"), false);

  await assert.rejects(
    () => getRegistrationForActor(fixture.playerA2, fixture.coachA),
    (error: any) => error.statusCode === 403,
  );
});

test("a welfare officer sees medical fields and a secretary does not", async () => {
  const welfareView = await getRegistrationForActor(fixture.playerA1, fixture.welfareCandidate);
  assert.equal((welfareView.player as any).doctorName, "Dr Hidden Asthma");
  assert.equal((welfareView.player as any).additionalInformation, "Use inhaler before matches");

  const secretaryView = await getRegistrationForActor(fixture.playerA1, fixture.secretaryCandidate);
  assert.equal(secretaryView.player.name, "Ava Cole");
  assert.equal(Object.hasOwn(secretaryView.player, "doctorName"), false);
  assert.equal(Object.hasOwn(secretaryView.player, "additionalInformation"), false);
  assert.equal((secretaryView.player as any).streetAddress1, "14 Hidden Lane");
});

test("a coach cannot open a player from another club", async () => {
  await assert.rejects(
    () => getRegistrationForActor(fixture.playerB, fixture.coachA),
    (error: any) => error.statusCode === 403,
  );
  await assert.rejects(
    () => getRegistrationForActor(fixture.playerB, fixture.welfareCandidate),
    (error: any) => error.statusCode === 403,
  );
});

test("removing a coach from one assigned team is audited and leaves the other team in place", async () => {
  await removeStaffRole({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    userId: fixture.coachCandidate,
    role: "coach",
    teamId: fixture.teamA2,
  });
  const coach = await storage.getUser(fixture.coachCandidate);
  assert.equal((coach?.teamIds || []).includes(fixture.teamA1), true);
  assert.equal((coach?.teamIds || []).includes(fixture.teamA2), false);

  const remaining = await getRegistrationForActor(fixture.playerA1, fixture.coachCandidate);
  assert.equal(remaining.player.name, "Ava Cole");
  await assert.rejects(
    () => getRegistrationForActor(fixture.playerA2, fixture.coachCandidate),
    (error: any) => error.statusCode === 403,
  );

  const audits = await db.select().from(staffRoleAudits).where(eq(staffRoleAudits.targetUserId, fixture.coachCandidate));
  assert.equal(
    audits.some((row) => row.action === "remove" && row.role === "coach" && row.teamId === fixture.teamA2 && row.actorUserId === fixture.managerA),
    true,
  );
});

test("welfare exports succeed for a welfare officer and fail for a secretary, with no medical text in the secretary file", async () => {
  const welfareExport = await exportAdminReport({
    actorUserId: fixture.welfareCandidate,
    clubId: fixture.clubA,
    reportType: "members",
    fieldScope: "welfare",
  });
  assert.match(welfareExport.csv, /Dr Hidden Asthma/);

  await assert.rejects(
    () => exportAdminReport({
      actorUserId: fixture.secretaryCandidate,
      clubId: fixture.clubA,
      reportType: "members",
      fieldScope: "welfare",
    }),
    (error: any) => error.statusCode === 403,
  );

  const secretaryExport = await exportAdminReport({
    actorUserId: fixture.secretaryCandidate,
    clubId: fixture.clubA,
    reportType: "members",
    fieldScope: "general",
  });
  assert.equal(secretaryExport.csv.includes("Dr Hidden Asthma"), false);
  assert.equal(secretaryExport.csv.includes("Use inhaler before matches"), false);

  await assert.rejects(
    () => getAdminDashboard({ actorUserId: fixture.welfareCandidate, clubId: fixture.clubB }),
    (error: any) => error.statusCode === 403,
  );
});

test("removing a secretary role is audited and the former secretary loses club registration access", async () => {
  await removeStaffRole({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    userId: fixture.secretaryCandidate,
    role: "secretary",
  });
  const audits = await db.select().from(staffRoleAudits).where(eq(staffRoleAudits.targetUserId, fixture.secretaryCandidate));
  assert.equal(audits.some((row) => row.action === "remove" && row.role === "secretary" && row.actorUserId === fixture.managerA), true);

  await assert.rejects(
    () => getRegistrationForActor(fixture.playerA1, fixture.secretaryCandidate),
    (error: any) => error.statusCode === 403,
  );
});
