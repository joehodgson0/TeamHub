import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const { clubs, clubMemberships, events, teams, users } = await import("@shared/schema");
const { startPlayerRegistration } = await import("./registrationService.ts");
const { getVisibleEventForUser, listVisibleEventsForUser } = await import("./eventVisibilityService.ts");
const {
  createClubWideEvent,
  listClubCalendarForUser,
} = await import("./clubCalendarService.ts");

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
  childA: string;
  childB: string;
  teamTrainingId: string;
  teamMatchId: string;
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
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.coachA, `coach-a-${ids.coachA}@example.test`, ["coach"], ids.clubA, [ids.teamA]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);
  await insertUser(ids.managerB, `manager-b-${ids.managerB}@example.test`, ["clubManager"], ids.clubB);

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

  const teamTrainingId = `event_${randomUUID()}`;
  const teamMatchId = `event_${randomUUID()}`;
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await db.insert(events).values([
    { id: teamTrainingId, type: "training", location: "Pitch 1", startTime: start, endTime: end, teamId: ids.teamA, clubId: ids.clubA },
    { id: teamMatchId, type: "match", location: "Pitch 2", startTime: start, endTime: end, teamId: ids.teamA, clubId: ids.clubA, opponent: "Rovers" },
  ]);

  return {
    ...ids,
    childA: childA.player.id,
    childB: childB.player.id,
    teamTrainingId,
    teamMatchId,
  };
}

let fixture: Fixture;
let clubWideTrainingId = "";
let clubWideMatchId = "";

before(async () => {
  fixture = await seed();
});

after(async () => {
  // Leave fixture rows in the local test database; IDs are unique per run.
});

function clubEventTimes() {
  const startTime = new Date(Date.now() + 48 * 60 * 60 * 1000);
  const endTime = new Date(startTime.getTime() + 90 * 60 * 1000);
  return { startTime, endTime };
}

test("a club manager can create a club-wide event for their club", async () => {
  const { startTime, endTime } = clubEventTimes();
  const created = await createClubWideEvent({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    type: "training",
    name: "Club skills session",
    location: "Main hall",
    startTime,
    endTime,
  });

  clubWideTrainingId = created.id;
  assert.equal(created.clubId, fixture.clubA);
  assert.equal(created.teamId, null);
  assert.equal(created.name, "Club skills session");
  assert.equal(created.type, "training");
});

test("a coach who is not a club manager cannot create a club-wide event", async () => {
  const { startTime, endTime } = clubEventTimes();
  const error = await createClubWideEvent({
    actorUserId: fixture.coachA,
    clubId: fixture.clubA,
    type: "social",
    name: "Coach social",
    location: "Clubhouse",
    startTime,
    endTime,
  }).catch((caught) => caught);

  assert.equal(error.statusCode, 403);
});

test("a parent cannot create a club-wide event", async () => {
  const { startTime, endTime } = clubEventTimes();
  const error = await createClubWideEvent({
    actorUserId: fixture.parentA,
    clubId: fixture.clubA,
    type: "social",
    name: "Parent social",
    location: "Clubhouse",
    startTime,
    endTime,
  }).catch((caught) => caught);

  assert.equal(error.statusCode, 403);
});

test("a club manager of another club cannot create or edit this club's club-wide events", async () => {
  const { startTime, endTime } = clubEventTimes();
  const createError = await createClubWideEvent({
    actorUserId: fixture.managerB,
    clubId: fixture.clubA,
    type: "social",
    name: "Other club social",
    location: "Away hall",
    startTime,
    endTime,
  }).catch((caught) => caught);
  assert.equal(createError.statusCode, 403);

  const { updateClubWideEvent } = await import("./clubCalendarService.ts");
  const editError = await updateClubWideEvent({
    actorUserId: fixture.managerB,
    eventId: clubWideTrainingId,
    updates: { name: "Hijacked" },
  }).catch((caught) => caught);
  assert.equal(editError.statusCode, 403);
});

test("the club calendar returns that club-wide event to members of that club and not to another club", async () => {
  const calendarA = await listClubCalendarForUser(fixture.parentA, fixture.clubA);
  assert.equal(calendarA.some((event) => event.id === clubWideTrainingId), true);
  assert.equal(calendarA.some((event) => event.id === fixture.teamTrainingId), true);

  const listed = await listVisibleEventsForUser(fixture.parentA);
  assert.equal(listed.some((event) => event.id === clubWideTrainingId), true);

  const otherClubCalendar = await listClubCalendarForUser(fixture.parentB, fixture.clubA).catch((caught) => caught);
  if (Array.isArray(otherClubCalendar)) {
    assert.equal(otherClubCalendar.some((event) => event.id === clubWideTrainingId), false);
  } else {
    assert.equal(otherClubCalendar.statusCode, 403);
  }

  const parentBOwnCalendar = await listClubCalendarForUser(fixture.parentB, fixture.clubB);
  assert.equal(parentBOwnCalendar.some((event) => event.id === clubWideTrainingId), false);

  const leaked = await getVisibleEventForUser(fixture.parentB, clubWideTrainingId);
  assert.equal(leaked, null);
});

test("trialists can see club-wide training but not club-wide matches, and team match visibility still holds", async () => {
  const { startTime, endTime } = clubEventTimes();
  const match = await createClubWideEvent({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    type: "match",
    name: "Club friendly",
    opponent: "Academy XI",
    location: "Main pitch",
    startTime,
    endTime,
  });
  clubWideMatchId = match.id;

  const calendar = await listClubCalendarForUser(fixture.parentA, fixture.clubA);
  assert.equal(calendar.some((event) => event.id === clubWideTrainingId), true);
  assert.equal(calendar.some((event) => event.id === clubWideMatchId), false);
  assert.equal(calendar.some((event) => event.id === fixture.teamTrainingId), true);
  assert.equal(calendar.some((event) => event.id === fixture.teamMatchId), false);

  const visibleMatch = await getVisibleEventForUser(fixture.parentA, clubWideMatchId);
  assert.equal(visibleMatch, null);
  const visibleTeamMatch = await getVisibleEventForUser(fixture.parentA, fixture.teamMatchId);
  assert.equal(visibleTeamMatch, null);
});
