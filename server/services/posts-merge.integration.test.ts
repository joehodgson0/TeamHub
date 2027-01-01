import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { db } = await import("../db.ts");
const {
  clubMemberships,
  clubMessages,
  clubMessageRecipients,
  clubs,
  playerRegistrations,
  players,
  posts,
  teams,
  users,
} = await import("@shared/schema");
const { startPlayerRegistration } = await import("./registrationService.ts");
const { setEmailProviderForTests } = await import("../email/index.ts");
const {
  MessagingError,
  listInboxMessages,
  listMessageFeed,
  sendClubMessage,
} = await import("./messagingService.ts");
const {
  listLegacyPostsForActor,
  migrateLegacyPostsToClubMessages,
} = await import("./postsMigrationService.ts");

type SentEmail = { to: string; subject: string; text: string };
const sentEmails: SentEmail[] = [];

type Fixture = {
  clubA: string;
  clubB: string;
  teamA1: string;
  teamA2: string;
  teamB: string;
  parentA: string;
  parentAEmail: string;
  parentB: string;
  coachA1: string;
  coachA2: string;
  coachBothTeams: string;
  managerA: string;
  childA1: string;
  childA2: string;
  childB: string;
};

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA1: `team_${randomUUID()}`,
  teamA2: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  coachA1: `user_${randomUUID()}`,
  coachA2: `user_${randomUUID()}`,
  coachBothTeams: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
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
  const membershipRoles = roles.filter((role) =>
    role === "coach" || role === "parent" || role === "clubManager"
  );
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
  const teamA1Code = `A1${suffix}`;
  const teamA2Code = `A2${suffix}`;
  const teamBCode = `TB${suffix}`;
  const parentAEmail = `parent-a-${ids.parentA}@example.test`;

  await db.insert(clubs).values([
    { id: ids.clubA, name: "Club A", code: `CA${suffix}` },
    { id: ids.clubB, name: "Club B", code: `CB${suffix}` },
  ]);
  await db.insert(teams).values([
    { id: ids.teamA1, name: "Academy U10", ageGroup: "U10", code: teamA1Code, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamA2, name: "Futsal U11", ageGroup: "U11", code: teamA2Code, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamB, name: "Club B U10", ageGroup: "U10", code: teamBCode, clubId: ids.clubB, playerIds: [] },
  ]);

  await insertUser(ids.parentA, parentAEmail, ["parent"], ids.clubA);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.coachA1, `coach-a1-${ids.coachA1}@example.test`, ["coach"], ids.clubA, [ids.teamA1]);
  await insertUser(ids.coachA2, `coach-a2-${ids.coachA2}@example.test`, ["coach"], ids.clubA, [ids.teamA2]);
  await insertUser(ids.coachBothTeams, `coach-both-${ids.coachBothTeams}@example.test`, ["coach"], ids.clubA, [ids.teamA1, ids.teamA2]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);

  const childA1 = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: teamA1Code,
  });
  const childA2 = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Cara Dunn",
    dateOfBirth: new Date("2015-08-01"),
    teamCode: teamA2Code,
  });
  const childB = await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Drew Ellis",
    dateOfBirth: new Date("2016-01-20"),
    teamCode: teamBCode,
  });

  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childA1.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childA2.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childB.player.id));

  return {
    clubA: ids.clubA,
    clubB: ids.clubB,
    teamA1: ids.teamA1,
    teamA2: ids.teamA2,
    teamB: ids.teamB,
    parentA: ids.parentA,
    parentAEmail,
    parentB: ids.parentB,
    coachA1: ids.coachA1,
    coachA2: ids.coachA2,
    coachBothTeams: ids.coachBothTeams,
    managerA: ids.managerA,
    childA1: childA1.player.id,
    childA2: childA2.player.id,
    childB: childB.player.id,
  };
}

let fixture: Fixture;

before(async () => {
  setEmailProviderForTests({
    name: "test",
    async sendEmail(params) {
      sentEmails.push({ to: params.to, subject: params.subject, text: params.text });
      return { success: true, messageId: `email_${sentEmails.length}` };
    },
  });
  fixture = await seed();
});

after(() => {
  setEmailProviderForTests(null);
});

test("migrating a team post copies author, team audience, title, body and created date, and marks existing recipients read", async () => {
  const createdAt = new Date("2026-03-14T10:15:00.000Z");
  const postId = `post_${randomUUID()}`;
  await db.insert(posts).values({
    id: postId,
    type: "announcement",
    title: "U10 won 3-1",
    content: "Ava scored twice at home.",
    authorId: fixture.coachA1,
    authorName: "Coach A1",
    authorRole: "Team Manager",
    teamId: fixture.teamA1,
    clubId: fixture.clubA,
    createdAt,
  });

  const first = await migrateLegacyPostsToClubMessages();
  assert.equal(first.copied >= 1, true);

  const migrated = (await db.select().from(clubMessages).where(eq(clubMessages.legacyPostId, postId)))[0];
  assert.ok(migrated);
  assert.equal(migrated.senderUserId, fixture.coachA1);
  assert.equal(migrated.title, "U10 won 3-1");
  assert.equal(migrated.body, "Ava scored twice at home.");
  assert.equal(migrated.audienceType, "teams");
  assert.deepEqual(migrated.audienceTeamIds, [fixture.teamA1]);
  assert.equal(migrated.clubId, fixture.clubA);
  assert.equal(migrated.createdAt.toISOString(), createdAt.toISOString());
  assert.equal(migrated.kind, "team_update");
  assert.equal(migrated.sendEmail, false);

  const recipients = await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, migrated.id));
  const parentRecipient = recipients.find((row) => row.userId === fixture.parentA);
  assert.ok(parentRecipient);
  assert.equal(parentRecipient?.inboxStatus, "read");
  assert.equal(recipients.some((row) => row.userId === fixture.parentB), false);

  const inbox = await listInboxMessages(fixture.parentA);
  const inboxItem = inbox.find((item) => item.id === migrated.id);
  assert.ok(inboxItem);
  assert.equal(inboxItem?.unread, false);

  const second = await migrateLegacyPostsToClubMessages();
  const copies = await db.select().from(clubMessages).where(eq(clubMessages.legacyPostId, postId));
  assert.equal(copies.length, 1);
  assert.equal(second.copied, 0);
});

test("migrating a club post keeps the club audience and original created date", async () => {
  const createdAt = new Date("2026-04-02T08:00:00.000Z");
  const postId = `post_${randomUUID()}`;
  await db.insert(posts).values({
    id: postId,
    type: "announcement",
    title: "Nets are in the blue shed",
    content: "Collect the nets from the blue shed by the car park.",
    authorId: fixture.managerA,
    authorName: "Manager A",
    authorRole: "Club Administrator",
    teamId: null,
    clubId: fixture.clubA,
    createdAt,
  });

  await migrateLegacyPostsToClubMessages();
  const migrated = (await db.select().from(clubMessages).where(eq(clubMessages.legacyPostId, postId)))[0];
  assert.ok(migrated);
  assert.equal(migrated.senderUserId, fixture.managerA);
  assert.equal(migrated.audienceType, "club");
  assert.equal(migrated.title, "Nets are in the blue shed");
  assert.equal(migrated.body, "Collect the nets from the blue shed by the car park.");
  assert.equal(migrated.createdAt.toISOString(), createdAt.toISOString());
  assert.equal(migrated.kind, "general");
});

test("legacy post listing returns migrated messages in the old post shape for the parent", async () => {
  const postId = `post_${randomUUID()}`;
  await db.insert(posts).values({
    id: postId,
    type: "kit_request",
    title: "Bring shin pads",
    content: "Shin pads are required on Saturday.",
    authorId: fixture.coachA1,
    authorName: "Coach A1",
    authorRole: "Team Manager",
    teamId: fixture.teamA1,
    clubId: fixture.clubA,
    createdAt: new Date("2026-05-01T12:00:00.000Z"),
  });
  await migrateLegacyPostsToClubMessages();

  const parentPosts = await listLegacyPostsForActor(fixture.parentA);
  const mapped = parentPosts.find((post) => post.title === "Bring shin pads");
  assert.ok(mapped);
  assert.equal(mapped?.content, "Shin pads are required on Saturday.");
  assert.equal(mapped?.authorId, fixture.coachA1);
  assert.equal(mapped?.teamId, fixture.teamA1);
  assert.equal(mapped?.type, "kit_request");
  assert.equal("body" in (mapped as object), false);

  const otherClubPosts = await listLegacyPostsForActor(fixture.parentB);
  assert.equal(otherClubPosts.some((post) => post.title === "Bring shin pads"), false);
});

test("a coach assigned to two teams can send a match report to each of those teams", async () => {
  const first = await sendClubMessage({
    actorUserId: fixture.coachBothTeams,
    clubId: fixture.clubA,
    kind: "match_report",
    title: "U10 report from two-team coach",
    body: "Academy U10 won 2-0.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
    sendEmail: false,
  });
  const second = await sendClubMessage({
    actorUserId: fixture.coachBothTeams,
    clubId: fixture.clubA,
    kind: "match_report",
    title: "Futsal report from two-team coach",
    body: "Futsal U11 drew 1-1.",
    audienceType: "teams",
    teamIds: [fixture.teamA2],
    sendEmail: false,
  });
  const parentInbox = await listInboxMessages(fixture.parentA);
  assert.equal(parentInbox.some((item) => item.id === first.id && item.kind === "match_report"), true);
  assert.equal(parentInbox.some((item) => item.id === second.id && item.kind === "match_report"), true);
});

test("a coach can send a match report to their assigned team and cannot send one to another team in the same club", async () => {
  const sent = await sendClubMessage({
    actorUserId: fixture.coachA1,
    clubId: fixture.clubA,
    kind: "match_report",
    title: "U10 beat Rovers 2-0",
    body: "Clean sheet and two first-half goals.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
    sendEmail: false,
  });
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === sent.id && item.kind === "match_report"), true);

  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.coachA1,
      clubId: fixture.clubA,
      kind: "match_report",
      title: "Futsal report",
      body: "Should not send.",
      audienceType: "teams",
      teamIds: [fixture.teamA2],
      sendEmail: false,
    }),
    (error: unknown) => error instanceof MessagingError && error.statusCode === 403,
  );
});

test("a match report does not email the parent unless the sender ticks the email copy", async () => {
  sentEmails.length = 0;
  await sendClubMessage({
    actorUserId: fixture.coachA1,
    clubId: fixture.clubA,
    kind: "match_report",
    title: "No email report",
    body: "Inbox only.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
    sendEmail: false,
  });
  assert.equal(sentEmails.some((email) => email.subject.includes("No email report")), false);

  await sendClubMessage({
    actorUserId: fixture.coachA1,
    clubId: fixture.clubA,
    kind: "match_report",
    title: "Emailed report",
    body: "Please also email this.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
    sendEmail: true,
  });
  assert.equal(sentEmails.some((email) => email.to === fixture.parentAEmail && email.subject.includes("Emailed report")), true);
});

test("the parent feed shows the club notice and their team match report as a newest-first timeline", async () => {
  const older = await sendClubMessage({
    actorUserId: fixture.coachA1,
    clubId: fixture.clubA,
    kind: "match_report",
    title: "Older U10 report",
    body: "First match of the weekend.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
    sendEmail: false,
  });
  const newer = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Where the nets are",
    body: "The nets are in the blue shed.",
    audienceType: "club",
    sendEmail: false,
  });
  const otherTeam = await sendClubMessage({
    actorUserId: fixture.coachA2,
    clubId: fixture.clubA,
    kind: "team_update",
    title: "Futsal only",
    body: "This should stay on the futsal feed.",
    audienceType: "teams",
    teamIds: [fixture.teamA2],
    sendEmail: false,
  });

  const clubFeed = await listMessageFeed(fixture.parentA, { scope: "club" });
  assert.equal(clubFeed.some((item) => item.id === newer.id && item.body === "The nets are in the blue shed."), true);
  assert.equal(clubFeed.some((item) => item.id === older.id), false);

  const teamFeed = await listMessageFeed(fixture.parentA, { scope: "team", teamId: fixture.teamA1 });
  assert.equal(teamFeed.some((item) => item.id === older.id && item.title === "Older U10 report"), true);
  assert.equal(teamFeed.some((item) => item.id === otherTeam.id), false);

  const timeline = await listMessageFeed(fixture.parentA, { scope: "all" });
  const newerIndex = timeline.findIndex((item) => item.id === newer.id);
  const olderIndex = timeline.findIndex((item) => item.id === older.id);
  assert.equal(newerIndex >= 0 && olderIndex >= 0, true);
  assert.equal(newerIndex < olderIndex, true);
  assert.equal(timeline.some((item) => item.id === otherTeam.id), true);

  const otherClubFeed = await listMessageFeed(fixture.parentB, { scope: "all" });
  assert.equal(otherClubFeed.some((item) => item.id === newer.id), false);
  assert.equal(otherClubFeed.some((item) => item.id === older.id), false);
});
