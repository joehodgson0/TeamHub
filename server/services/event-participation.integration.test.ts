import assert from "node:assert/strict";
import { before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";
process.env.NODE_ENV = "test";

const { db } = await import("../db.ts");
const { clubMemberships, clubs, events, playerRegistrations, teams, users } = await import("@shared/schema");
const { startPlayerRegistration } = await import("./registrationService.ts");
const { storage } = await import("../storage.ts");
const {
  EventParticipationError,
  updateEventAttendance,
  updateEventAvailability,
} = await import("./eventParticipationService.ts");

const ids = {
  clubA: `club_${randomUUID()}`,
  teamA1: `team_${randomUUID()}`,
  teamA2: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentOther: `user_${randomUUID()}`,
  coachA1: `user_${randomUUID()}`,
  coachA2: `user_${randomUUID()}`,
  coachBoth: `user_${randomUUID()}`,
};

let childA1 = "";
let childA2 = "";
let trialistA1 = "";
let upcomingTraining = "";
let upcomingMatch = "";
let completedTraining = "";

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
  await db.insert(clubMemberships).values({
    userId: id,
    clubId,
    roles: roles as any,
  });
}

before(async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  await db.insert(clubs).values({ id: ids.clubA, name: "Club A", code: `EA${suffix}` });
  await db.insert(teams).values([
    { id: ids.teamA1, name: "Academy U10", ageGroup: "U10", code: `A1${suffix}`, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamA2, name: "Futsal U11", ageGroup: "U11", code: `A2${suffix}`, clubId: ids.clubA, playerIds: [] },
  ]);
  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentOther, `parent-other-${ids.parentOther}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.coachA1, `coach-a1-${ids.coachA1}@example.test`, ["coach"], ids.clubA, [ids.teamA1]);
  await insertUser(ids.coachA2, `coach-a2-${ids.coachA2}@example.test`, ["coach"], ids.clubA, [ids.teamA2]);
  await insertUser(ids.coachBoth, `coach-both-${ids.coachBoth}@example.test`, ["coach"], ids.clubA, [ids.teamA1, ids.teamA2]);

  const registeredA1 = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: `A1${suffix}`,
  });
  const registeredA2 = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Cara Dunn",
    dateOfBirth: new Date("2015-08-01"),
    teamCode: `A2${suffix}`,
  });
  const registeredTrialist = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Theo Trial",
    dateOfBirth: new Date("2016-09-01"),
    teamCode: `A1${suffix}`,
  });
  await startPlayerRegistration({
    parentUserId: ids.parentOther,
    name: "Other Child",
    dateOfBirth: new Date("2016-03-03"),
    teamCode: `A1${suffix}`,
  });
  childA1 = registeredA1.player.id;
  childA2 = registeredA2.player.id;
  trialistA1 = registeredTrialist.player.id;

  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childA1));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childA2));
  await db.update(playerRegistrations).set({
    membershipStatus: "trialist",
    registrationStatus: "ready",
  }).where(eq(playerRegistrations.playerId, trialistA1));

  const upcomingStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
  upcomingTraining = `event_${randomUUID()}`;
  upcomingMatch = `event_${randomUUID()}`;
  completedTraining = `event_${randomUUID()}`;
  await db.insert(events).values([
    {
      id: upcomingTraining,
      type: "training",
      location: "Pitch 1",
      startTime: upcomingStart,
      endTime: new Date(upcomingStart.getTime() + 60 * 60 * 1000),
      teamId: ids.teamA1,
      clubId: ids.clubA,
    },
    {
      id: upcomingMatch,
      type: "match",
      opponent: "Rovers",
      location: "Pitch 1",
      startTime: upcomingStart,
      endTime: new Date(upcomingStart.getTime() + 90 * 60 * 1000),
      teamId: ids.teamA1,
      clubId: ids.clubA,
    },
    {
      id: completedTraining,
      type: "training",
      location: "Pitch 1",
      startTime: new Date(Date.now() - 3 * 60 * 60 * 1000),
      endTime: new Date(Date.now() - 2 * 60 * 60 * 1000),
      teamId: ids.teamA1,
      clubId: ids.clubA,
    },
  ]);
});

test("a parent can mark their own child unavailable and the stored value is unavailable", async () => {
  await updateEventAvailability({
    actorUserId: ids.parentA,
    eventId: upcomingTraining,
    playerId: childA1,
    availability: "unavailable",
  });
  const event = await storage.getEvent(upcomingTraining);
  assert.equal(event?.availability?.[childA1], "unavailable");
});

test("a parent cannot change another family's child and the original availability stays pending", async () => {
  await assert.rejects(
    () => updateEventAvailability({
      actorUserId: ids.parentOther,
      eventId: upcomingTraining,
      playerId: childA1,
      availability: "available",
    }),
    (error: unknown) => error instanceof EventParticipationError && error.statusCode === 403,
  );
  const event = await storage.getEvent(upcomingTraining);
  assert.equal(event?.availability?.[childA1], "unavailable");
});

test("a trialist parent can set training availability and cannot set match availability", async () => {
  await updateEventAvailability({
    actorUserId: ids.parentA,
    eventId: upcomingTraining,
    playerId: trialistA1,
    availability: "available",
  });
  const training = await storage.getEvent(upcomingTraining);
  assert.equal(training?.availability?.[trialistA1], "available");

  await assert.rejects(
    () => updateEventAvailability({
      actorUserId: ids.parentA,
      eventId: upcomingMatch,
      playerId: trialistA1,
      availability: "available",
    }),
    (error: unknown) => error instanceof EventParticipationError && error.statusCode === 403,
  );
  const match = await storage.getEvent(upcomingMatch);
  assert.equal(match?.availability?.[trialistA1], undefined);
});

test("a coach can record attendance only for an assigned team", async () => {
  await updateEventAttendance({
    actorUserId: ids.coachA1,
    eventId: completedTraining,
    playerId: childA1,
    attendance: "attended",
  });
  const recorded = await storage.getEvent(completedTraining);
  assert.equal(recorded?.attendance?.[childA1], "attended");

  await assert.rejects(
    () => updateEventAttendance({
      actorUserId: ids.coachA2,
      eventId: completedTraining,
      playerId: childA1,
      attendance: "absent",
    }),
    (error: unknown) => error instanceof EventParticipationError && error.statusCode === 403,
  );
  const unchanged = await storage.getEvent(completedTraining);
  assert.equal(unchanged?.attendance?.[childA1], "attended");
});

test("a multi-team coach can record attendance for each assigned team", async () => {
  const completedA2 = `event_${randomUUID()}`;
  await db.insert(events).values({
    id: completedA2,
    type: "training",
    location: "Hall",
    startTime: new Date(Date.now() - 3 * 60 * 60 * 1000),
    endTime: new Date(Date.now() - 2 * 60 * 60 * 1000),
    teamId: ids.teamA2,
    clubId: ids.clubA,
  });

  await updateEventAttendance({
    actorUserId: ids.coachBoth,
    eventId: completedTraining,
    playerId: childA1,
    attendance: "absent",
  });
  await updateEventAttendance({
    actorUserId: ids.coachBoth,
    eventId: completedA2,
    playerId: childA2,
    attendance: "attended",
  });

  const teamA1Event = await storage.getEvent(completedTraining);
  const teamA2Event = await storage.getEvent(completedA2);
  assert.equal(teamA1Event?.attendance?.[childA1], "absent");
  assert.equal(teamA2Event?.attendance?.[childA2], "attended");
});

test("a parent cannot record attendance", async () => {
  await assert.rejects(
    () => updateEventAttendance({
      actorUserId: ids.parentA,
      eventId: completedTraining,
      playerId: childA1,
      attendance: "attended",
    }),
    (error: unknown) => error instanceof EventParticipationError && error.statusCode === 403,
  );
  const event = await storage.getEvent(completedTraining);
  assert.equal(event?.attendance?.[childA1], "absent");
});
