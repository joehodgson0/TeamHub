import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const { clubMemberships, clubs, teams, users } = await import("@shared/schema");
const { startPlayerRegistration } = await import("./registrationService.ts");
const {
  amendSquadNumber,
  approveSquadNumberRequest,
  getSquadNumberBoard,
  releaseSquadNumber,
  requestSquadNumber,
  reserveSquadNumber,
  assignReservedSquadNumber,
} = await import("./squadNumberService.ts");
const { getCurrentSeason } = await import("@shared/season");

type Fixture = {
  clubA: string;
  clubB: string;
  teamA: string;
  teamB: string;
  parentA: string;
  parentA2: string;
  parentB: string;
  coachA: string;
  coachB: string;
  managerA: string;
  managerB: string;
  childA: string;
  childA2: string;
  childB: string;
};

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentA2: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  coachA: `user_${randomUUID()}`,
  coachB: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
  managerB: `user_${randomUUID()}`,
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
  await db.insert(clubMemberships).values({
    userId: id,
    clubId,
    roles: roles.filter((role) => role === "coach" || role === "parent" || role === "clubManager") as any,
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
  await insertUser(ids.parentA2, `parent-a2-${ids.parentA2}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.coachA, `coach-a-${ids.coachA}@example.test`, ["coach"], ids.clubA, [ids.teamA]);
  await insertUser(ids.coachB, `coach-b-${ids.coachB}@example.test`, ["coach"], ids.clubB, [ids.teamB]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);
  await insertUser(ids.managerB, `manager-b-${ids.managerB}@example.test`, ["clubManager"], ids.clubB);

  const childA = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: teamACode,
  });
  const childA2 = await startPlayerRegistration({
    parentUserId: ids.parentA2,
    name: "Chloe Hart",
    dateOfBirth: new Date("2016-08-03"),
    teamCode: teamACode,
  });
  const childB = await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Ben Shaw",
    dateOfBirth: new Date("2015-03-10"),
    teamCode: teamBCode,
  });

  return {
    ...ids,
    childA: childA.player.id,
    childA2: childA2.player.id,
    childB: childB.player.id,
  };
}

let fixture: Fixture;
const season = getCurrentSeason(new Date("2026-12-23"));

before(async () => {
  fixture = await seed();
});

after(async () => {
  // Leave fixture rows in the local test database; IDs are unique per run.
});

test("a parent sees available squad numbers for their child's team", async () => {
  const board = await getSquadNumberBoard({
    actorUserId: fixture.parentA,
    teamId: fixture.teamA,
    season,
  });

  assert.equal(board.season, season);
  assert.equal(board.min, 1);
  assert.equal(board.max, 99);
  assert.equal(board.availableNumbers.includes(7), true);
  assert.equal(board.availableNumbers.includes(10), true);
  assert.equal(board.children.some((child) => child.playerId === fixture.childA), true);
  assert.equal(board.children.some((child) => child.playerId === fixture.childA2), false);
});

test("a parent can request an available number for their own child", async () => {
  const requested = await requestSquadNumber({
    actorUserId: fixture.parentA,
    playerId: fixture.childA,
    number: 7,
    season,
  });

  assert.equal(requested.playerId, fixture.childA);
  assert.equal(requested.number, 7);
  assert.equal(requested.status, "requested");
  assert.equal(requested.teamId, fixture.teamA);
  assert.equal(requested.season, season);

  const board = await getSquadNumberBoard({
    actorUserId: fixture.parentA,
    teamId: fixture.teamA,
    season,
  });
  assert.equal(board.availableNumbers.includes(7), false);
  assert.equal(board.children[0]?.allocation?.number, 7);
  assert.equal(board.children[0]?.allocation?.status, "requested");
});

test("an assigned coach can approve a parent request", async () => {
  const board = await getSquadNumberBoard({
    actorUserId: fixture.coachA,
    teamId: fixture.teamA,
    season,
  });
  const pending = board.allocations.find((row) => row.playerId === fixture.childA && row.status === "requested");
  assert.ok(pending);

  const approved = await approveSquadNumberRequest({
    actorUserId: fixture.coachA,
    allocationId: pending!.id,
  });
  assert.equal(approved.status, "approved");
  assert.equal(approved.number, 7);
});

test("staff can reserve a number and later amend an approved number", async () => {
  const reserved = await reserveSquadNumber({
    actorUserId: fixture.managerA,
    teamId: fixture.teamA,
    number: 10,
    season,
  });
  assert.equal(reserved.status, "reserved");
  assert.equal(reserved.number, 10);
  assert.equal(reserved.playerId, null);

  const parentBoard = await getSquadNumberBoard({
    actorUserId: fixture.parentA2,
    teamId: fixture.teamA,
    season,
  });
  assert.equal(parentBoard.availableNumbers.includes(10), false);

  const requested = await requestSquadNumber({
    actorUserId: fixture.parentA2,
    playerId: fixture.childA2,
    number: 11,
    season,
  });
  const approved = await approveSquadNumberRequest({
    actorUserId: fixture.managerA,
    allocationId: requested.id,
  });
  assert.equal(approved.status, "approved");

  const amended = await amendSquadNumber({
    actorUserId: fixture.coachA,
    allocationId: approved.id,
    number: 12,
  });
  assert.equal(amended.number, 12);
  assert.equal(amended.status, "approved");

  const afterAmend = await getSquadNumberBoard({
    actorUserId: fixture.parentA2,
    teamId: fixture.teamA,
    season,
  });
  assert.equal(afterAmend.availableNumbers.includes(11), true);
  assert.equal(afterAmend.availableNumbers.includes(12), false);
});

test("staff can release a reservation so the number becomes available again", async () => {
  const board = await getSquadNumberBoard({
    actorUserId: fixture.coachA,
    teamId: fixture.teamA,
    season,
  });
  const reserved = board.allocations.find((row) => row.number === 10 && row.status === "reserved");
  assert.ok(reserved);

  const released = await releaseSquadNumber({
    actorUserId: fixture.coachA,
    allocationId: reserved!.id,
  });
  assert.equal(released.status, "released");

  const parentBoard = await getSquadNumberBoard({
    actorUserId: fixture.parentA,
    teamId: fixture.teamA,
    season,
  });
  assert.equal(parentBoard.availableNumbers.includes(10), true);
});

test("two concurrent requests cannot allocate the same number twice in the same team and season", async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const team = await db.select().from(teams).where(eq(teams.id, fixture.teamA)).limit(1);
  const teamCode = team[0]?.code;
  assert.ok(teamCode);

  const parentC = `user_${randomUUID()}`;
  const parentD = `user_${randomUUID()}`;
  await insertUser(parentC, `parent-c-${parentC}@example.test`, ["parent"], fixture.clubA);
  await insertUser(parentD, `parent-d-${parentD}@example.test`, ["parent"], fixture.clubA);
  const childC = await startPlayerRegistration({
    parentUserId: parentC,
    name: `Casey ${suffix}`,
    dateOfBirth: new Date("2016-01-20"),
    teamCode,
  });
  const childD = await startPlayerRegistration({
    parentUserId: parentD,
    name: `Drew ${suffix}`,
    dateOfBirth: new Date("2016-02-21"),
    teamCode,
  });

  const [first, second] = await Promise.allSettled([
    requestSquadNumber({
      actorUserId: parentC,
      playerId: childC.player.id,
      number: 21,
      season,
    }),
    requestSquadNumber({
      actorUserId: parentD,
      playerId: childD.player.id,
      number: 21,
      season,
    }),
  ]);

  const successes = [first, second].filter((result) => result.status === "fulfilled");
  const failures = [first, second].filter((result) => result.status === "rejected");
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);

  const board = await getSquadNumberBoard({
    actorUserId: fixture.coachA,
    teamId: fixture.teamA,
    season,
  });
  const active = board.allocations.filter((row) => row.number === 21 && ["requested", "reserved", "approved"].includes(row.status));
  assert.equal(active.length, 1);
});

test("a parent cannot request a number for another family's child", async () => {
  const error = await requestSquadNumber({
    actorUserId: fixture.parentA,
    playerId: fixture.childA2,
    number: 30,
    season,
  }).catch((caught) => caught);
  assert.equal(error.statusCode, 403);
});

test("a parent cannot view another club's squad numbers", async () => {
  const error = await getSquadNumberBoard({
    actorUserId: fixture.parentA,
    teamId: fixture.teamB,
    season,
  }).catch((caught) => caught);
  assert.equal(error.statusCode, 403);
});

test("a coach from another team cannot reserve or approve numbers for this team", async () => {
  const reserveError = await reserveSquadNumber({
    actorUserId: fixture.coachB,
    teamId: fixture.teamA,
    number: 31,
    season,
  }).catch((caught) => caught);
  assert.equal(reserveError.statusCode, 403);

  const board = await getSquadNumberBoard({
    actorUserId: fixture.coachA,
    teamId: fixture.teamA,
    season,
  });
  const pending = board.allocations.find((row) => row.status === "requested");
  if (pending) {
    const approveError = await approveSquadNumberRequest({
      actorUserId: fixture.coachB,
      allocationId: pending.id,
    }).catch((caught) => caught);
    assert.equal(approveError.statusCode, 403);
  }
});

test("a taken number and a child who already has an allocation return distinct errors", async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const team = await db.select().from(teams).where(eq(teams.id, fixture.teamA)).limit(1);
  const teamCode = team[0]?.code;
  assert.ok(teamCode);
  const parentF = `user_${randomUUID()}`;
  await insertUser(parentF, `parent-f-${parentF}@example.test`, ["parent"], fixture.clubA);
  const childF = await startPlayerRegistration({
    parentUserId: parentF,
    name: `Frankie ${suffix}`,
    dateOfBirth: new Date("2016-05-05"),
    teamCode,
  });
  const taken = await requestSquadNumber({
    actorUserId: parentF,
    playerId: childF.player.id,
    number: 7,
    season,
  }).catch((caught) => caught);
  assert.equal(taken.statusCode, 409);
  assert.match(String(taken.message), /already taken/i);

  const reserved = await reserveSquadNumber({
    actorUserId: fixture.coachA,
    teamId: fixture.teamA,
    number: 14,
    season,
  });
  const assigned = await assignReservedSquadNumber({
    actorUserId: fixture.coachA,
    allocationId: reserved.id,
    playerId: fixture.childA,
  }).catch((caught) => caught);
  assert.equal(assigned.statusCode, 409);
  assert.match(String(assigned.message), /already has an active/i);
});

test("staff can attach a child to a reserved squad number", async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const team = await db.select().from(teams).where(eq(teams.id, fixture.teamA)).limit(1);
  const teamCode = team[0]?.code;
  assert.ok(teamCode);
  const parentE = `user_${randomUUID()}`;
  await insertUser(parentE, `parent-e-${parentE}@example.test`, ["parent"], fixture.clubA);
  const childE = await startPlayerRegistration({
    parentUserId: parentE,
    name: `Eden ${suffix}`,
    dateOfBirth: new Date("2016-03-03"),
    teamCode,
  });
  const reserved = await reserveSquadNumber({
    actorUserId: fixture.coachA,
    teamId: fixture.teamA,
    number: 18,
    season,
  });
  const assigned = await assignReservedSquadNumber({
    actorUserId: fixture.coachA,
    allocationId: reserved.id,
    playerId: childE.player.id,
  });
  assert.equal(assigned.playerId, childE.player.id);
  assert.equal(assigned.status, "reserved");
  assert.equal(assigned.number, 18);
});

test("a club manager from another club cannot manage this club's squad numbers", async () => {
  const error = await reserveSquadNumber({
    actorUserId: fixture.managerB,
    teamId: fixture.teamA,
    number: 32,
    season,
  }).catch((caught) => caught);
  assert.equal(error.statusCode, 403);
});
