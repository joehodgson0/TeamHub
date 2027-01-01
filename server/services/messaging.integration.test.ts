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
  clubMessageAudits,
  clubMessageDeliveries,
  clubMessageRecipients,
  clubPolicies,
  clubs,
  events,
  membershipPackages,
  membershipPackageVersions,
  membershipSubscriptions,
  playerGuardians,
  playerRegistrations,
  players,
  teams,
  users,
} = await import("@shared/schema");
const { startPlayerRegistration } = await import("./registrationService.ts");
const { setEmailProviderForTests } = await import("../email/index.ts");
const {
  MessagingError,
  getComposeOptions,
  getInboxMessage,
  listInboxMessages,
  listSentMessages,
  markInboxMessageRead,
  processDueClubMessages,
  retryFailedClubMessageDeliveries,
  sendClubMessage,
} = await import("./messagingService.ts");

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
  secondGuardianA: string;
  secondGuardianEmail: string;
  parentB: string;
  parentBEmail: string;
  parentPackage: string;
  parentPackageEmail: string;
  coachA1: string;
  coachA2: string;
  coachBothTeams: string;
  managerA: string;
  managerB: string;
  secretaryA: string;
  welfareA: string;
  financeA: string;
  childA1: string;
  childA1Trialist: string;
  childA2: string;
  childPackage: string;
  childB: string;
  packageA: string;
  policyA: string;
  matchA1: string;
};

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA1: `team_${randomUUID()}`,
  teamA2: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  secondGuardianA: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  parentPackage: `user_${randomUUID()}`,
  coachA1: `user_${randomUUID()}`,
  coachA2: `user_${randomUUID()}`,
  coachBothTeams: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
  managerB: `user_${randomUUID()}`,
  secretaryA: `user_${randomUUID()}`,
  welfareA: `user_${randomUUID()}`,
  financeA: `user_${randomUUID()}`,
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
    || role === "secretary" || role === "welfareOfficer" || role === "finance"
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
  const secondGuardianEmail = `guardian-a-${ids.secondGuardianA}@example.test`;
  const parentBEmail = `parent-b-${ids.parentB}@example.test`;
  const parentPackageEmail = `parent-pkg-${ids.parentPackage}@example.test`;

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
  await insertUser(ids.secondGuardianA, secondGuardianEmail, ["parent"], ids.clubA);
  await insertUser(ids.parentB, parentBEmail, ["parent"], ids.clubB);
  await insertUser(ids.parentPackage, parentPackageEmail, ["parent"], ids.clubA);
  await insertUser(ids.coachA1, `coach-a1-${ids.coachA1}@example.test`, ["coach"], ids.clubA, [ids.teamA1]);
  await insertUser(ids.coachA2, `coach-a2-${ids.coachA2}@example.test`, ["coach"], ids.clubA, [ids.teamA2]);
  await insertUser(ids.coachBothTeams, `coach-both-${ids.coachBothTeams}@example.test`, ["coach"], ids.clubA, [ids.teamA1, ids.teamA2]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);
  await insertUser(ids.managerB, `manager-b-${ids.managerB}@example.test`, ["clubManager"], ids.clubB);
  await insertUser(ids.secretaryA, `secretary-a-${ids.secretaryA}@example.test`, ["secretary"], ids.clubA);
  await insertUser(ids.welfareA, `welfare-a-${ids.welfareA}@example.test`, ["welfareOfficer"], ids.clubA);
  await insertUser(ids.financeA, `finance-a-${ids.financeA}@example.test`, ["finance"], ids.clubA);

  const childA1 = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: teamA1Code,
  });
  const childA1Trialist = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Theo Trial",
    dateOfBirth: new Date("2016-09-01"),
    teamCode: teamA1Code,
  });
  const childA2 = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Cara Dunn",
    dateOfBirth: new Date("2015-08-01"),
    teamCode: teamA2Code,
  });
  const childPackage = await startPlayerRegistration({
    parentUserId: ids.parentPackage,
    name: "Mia Package",
    dateOfBirth: new Date("2015-02-02"),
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
    membershipStatus: "trialist",
    registrationStatus: "ready",
  }).where(eq(playerRegistrations.playerId, childA1Trialist.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childA2.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childPackage.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childB.player.id));

  await db.insert(playerGuardians).values({
    playerId: childA1.player.id,
    userId: ids.secondGuardianA,
  });

  await db.update(players).set({
    doctorName: "Dr Hidden Asthma",
    doctorPhone: "07700900999",
    additionalRequirements: "Penicillin allergy",
  }).where(eq(players.id, childA1.player.id));

  const packageA = `pkg_${randomUUID()}`;
  const packageVersionA = `pkgv_${randomUUID()}`;
  await db.insert(membershipPackages).values({
    id: packageA,
    clubId: ids.clubA,
    status: "published",
    currentVersion: 1,
    createdBy: ids.managerA,
  });
  await db.insert(membershipPackageVersions).values({
    id: packageVersionA,
    packageId: packageA,
    version: 1,
    title: "Academy Gold",
    billingFrequency: "monthly",
    recurringPricePence: 4500,
    createdBy: ids.managerA,
  });
  await db.insert(membershipSubscriptions).values({
    id: `sub_${randomUUID()}`,
    clubId: ids.clubA,
    playerId: childPackage.player.id,
    parentUserId: ids.parentPackage,
    packageId: packageA,
    packageVersionId: packageVersionA,
    packageVersion: 1,
    purchasedTitle: "Academy Gold",
    purchasedBillingFrequency: "monthly",
    purchasedRecurringPricePence: 4500,
    status: "active",
  });

  const policyA = `policy_${randomUUID()}`;
  await db.insert(clubPolicies).values({
    id: policyA,
    clubId: ids.clubA,
    title: "Club code of conduct",
    required: true,
    currentVersion: 1,
    createdBy: ids.managerA,
  });

  const start = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const matchA1 = `event_${randomUUID()}`;
  await db.insert(events).values({
    id: matchA1,
    type: "match",
    location: "Home pitch",
    startTime: start,
    endTime: new Date(start.getTime() + 60 * 60 * 1000),
    teamId: ids.teamA1,
    clubId: ids.clubA,
  });

  return {
    clubA: ids.clubA,
    clubB: ids.clubB,
    teamA1: ids.teamA1,
    teamA2: ids.teamA2,
    teamB: ids.teamB,
    parentA: ids.parentA,
    parentAEmail,
    secondGuardianA: ids.secondGuardianA,
    secondGuardianEmail,
    parentB: ids.parentB,
    parentBEmail,
    parentPackage: ids.parentPackage,
    parentPackageEmail,
    coachA1: ids.coachA1,
    coachA2: ids.coachA2,
    coachBothTeams: ids.coachBothTeams,
    managerA: ids.managerA,
    managerB: ids.managerB,
    secretaryA: ids.secretaryA,
    welfareA: ids.welfareA,
    financeA: ids.financeA,
    childA1: childA1.player.id,
    childA1Trialist: childA1Trialist.player.id,
    childA2: childA2.player.id,
    childPackage: childPackage.player.id,
    childB: childB.player.id,
    packageA,
    policyA,
    matchA1,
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

test("club manager urgent club message reaches club guardians and not another club", async () => {
  sentEmails.length = 0;
  const sent = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "urgent",
    title: "Pitch closed",
    body: "Tonight's sessions are cancelled.",
    audienceType: "club",
  });

  const parentInbox = await listInboxMessages(fixture.parentA);
  const otherClubInbox = await listInboxMessages(fixture.parentB);
  assert.equal(parentInbox.some((item) => item.id === sent.id && item.kind === "urgent" && item.unread), true);
  assert.equal(otherClubInbox.some((item) => item.id === sent.id), false);

  const recipientIds = (await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, sent.id)))
    .map((row) => row.userId)
    .sort();
  assert.equal(recipientIds.includes(fixture.parentA), true);
  assert.equal(recipientIds.includes(fixture.secondGuardianA), true);
  assert.equal(recipientIds.includes(fixture.parentB), false);
  assert.equal(recipientIds.includes(fixture.managerB), false);

  const parentView = await getInboxMessage(fixture.parentA, sent.id);
  const serialized = JSON.stringify(parentView);
  assert.equal(serialized.includes(fixture.parentBEmail), false);
  assert.equal(serialized.includes(fixture.secondGuardianEmail), false);
  assert.equal(serialized.includes("Dr Hidden Asthma"), false);
  assert.equal(serialized.includes("07700900999"), false);
  assert.equal("recipientEmails" in parentView, false);
  assert.equal("recipients" in parentView, false);

  const emailTos = sentEmails.map((email) => email.to).sort();
  assert.equal(emailTos.includes(fixture.parentAEmail), true);
  assert.equal(emailTos.includes(fixture.parentBEmail), false);
  assert.equal(sentEmails.some((email) => email.subject.startsWith("URGENT:")), true);

  const deliveries = await db.select().from(clubMessageDeliveries).where(eq(clubMessageDeliveries.messageId, sent.id));
  const parentEmail = deliveries.find((row) => row.recipientUserId === fixture.parentA && row.channel === "email");
  const parentInboxDelivery = deliveries.find((row) => row.recipientUserId === fixture.parentA && row.channel === "inbox");
  const parentPush = deliveries.find((row) => row.recipientUserId === fixture.parentA && row.channel === "push");
  assert.equal(parentEmail?.status, "sent");
  assert.equal(parentInboxDelivery?.status, "sent");
  assert.equal(parentPush?.status, "queued");
});

test("targeting one child reaches every linked guardian and nobody else", async () => {
  const sent = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Kit collection",
    body: "Please collect Ava's kit on Friday.",
    audienceType: "children",
    playerIds: [fixture.childA1],
  });

  const recipientIds = (await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, sent.id)))
    .map((row) => row.userId)
    .sort();
  assert.deepEqual(recipientIds, [fixture.parentA, fixture.secondGuardianA].sort());
  assert.equal((await listInboxMessages(fixture.parentPackage)).some((item) => item.id === sent.id), false);
});

test("package targeting reaches families holding that package only", async () => {
  const sent = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Gold members workshop",
    body: "Saturday workshop details.",
    audienceType: "package",
    packageId: fixture.packageA,
  });

  const recipientIds = (await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, sent.id)))
    .map((row) => row.userId);
  assert.deepEqual(recipientIds, [fixture.parentPackage]);
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === sent.id), false);
});

test("coach can message an assigned team and cannot message another team in the same club", async () => {
  const sent = await sendClubMessage({
    actorUserId: fixture.coachA1,
    clubId: fixture.clubA,
    kind: "general",
    title: "U10 training moved",
    body: "Training is on the 3G pitch.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
  });
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === sent.id), true);

  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.coachA1,
      clubId: fixture.clubA,
      kind: "general",
      title: "Futsal note",
      body: "Should not send.",
      audienceType: "teams",
      teamIds: [fixture.teamA2],
    }),
    (error: unknown) => error instanceof MessagingError && error.statusCode === 403,
  );

  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.coachA1,
      clubId: fixture.clubA,
      kind: "general",
      title: "Club note",
      body: "Should not send.",
      audienceType: "club",
    }),
    (error: unknown) => error instanceof MessagingError && error.statusCode === 403,
  );
});

test("parent cannot send a club message", async () => {
  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.parentA,
      clubId: fixture.clubA,
      kind: "general",
      title: "Hello",
      body: "Parents cannot broadcast.",
      audienceType: "club",
    }),
    (error: unknown) => error instanceof MessagingError && error.statusCode === 403,
  );
});

test("another club manager cannot fetch a private message by copied id", async () => {
  const sent = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Private club note",
    body: "Club A only.",
    audienceType: "club",
  });

  await assert.rejects(
    () => getInboxMessage(fixture.managerB, sent.id),
    (error: unknown) => error instanceof MessagingError && error.statusCode === 404,
  );
  await assert.rejects(
    () => getInboxMessage(fixture.parentB, sent.id),
    (error: unknown) => error instanceof MessagingError && error.statusCode === 404,
  );
});

test("opening a received message marks inbox and email-independent read state", async () => {
  const sent = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Read receipt",
    body: "Please open this.",
    audienceType: "children",
    playerIds: [fixture.childA1],
  });

  const unread = await getInboxMessage(fixture.parentA, sent.id);
  assert.equal(unread.unread, true);
  await markInboxMessageRead(fixture.parentA, sent.id);
  const read = await getInboxMessage(fixture.parentA, sent.id);
  assert.equal(read.unread, false);

  const recipient = (await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, sent.id)))
    .find((row) => row.userId === fixture.parentA);
  assert.equal(recipient?.inboxStatus, "read");
  const inboxDelivery = (await db.select().from(clubMessageDeliveries).where(eq(clubMessageDeliveries.messageId, sent.id)))
    .find((row) => row.recipientUserId === fixture.parentA && row.channel === "inbox");
  assert.equal(inboxDelivery?.status, "read");
});

test("retrying delivery does not send the same email twice", async () => {
  sentEmails.length = 0;
  const sent = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Once only",
    body: "Do not duplicate.",
    audienceType: "children",
    playerIds: [fixture.childA2],
  });
  const firstCount = sentEmails.filter((email) => email.subject.includes("Once only")).length;
  assert.equal(firstCount, 1);

  await retryFailedClubMessageDeliveries(sent.id);
  await processDueClubMessages();
  const secondCount = sentEmails.filter((email) => email.subject.includes("Once only")).length;
  assert.equal(secondCount, 1);
});

test("scheduled reminder stays unsent until its send time", async () => {
  sentEmails.length = 0;
  const scheduledAt = new Date(Date.now() + 60 * 60 * 1000);
  const sent = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "reminder",
    title: "Bring water",
    body: "Training tomorrow.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
    scheduledAt,
  });

  assert.equal(sent.status, "scheduled");
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === sent.id), false);
  assert.equal(sentEmails.some((email) => email.subject.includes("Bring water")), false);

  await db.update(clubMessages).set({ scheduledAt: new Date(Date.now() - 1000) }).where(eq(clubMessages.id, sent.id));
  await processDueClubMessages();

  const inbox = await listInboxMessages(fixture.parentA);
  assert.equal(inbox.some((item) => item.id === sent.id && item.kind === "reminder"), true);
  assert.equal(sentEmails.some((email) => email.subject.includes("Bring water")), true);
});

test("match attendance request does not reach a trialist family through that child", async () => {
  const sent = await sendClubMessage({
    actorUserId: fixture.coachA1,
    clubId: fixture.clubA,
    kind: "attendance_request",
    title: "Confirm Saturday match",
    body: "Please confirm availability.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
    eventId: fixture.matchA1,
  });

  const recipients = await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, sent.id));
  const parentRecipient = recipients.find((row) => row.userId === fixture.parentA);
  assert.ok(parentRecipient);
  assert.equal(parentRecipient?.playerIds.includes(fixture.childA1), true);
  assert.equal(parentRecipient?.playerIds.includes(fixture.childA1Trialist), false);

  const view = await getInboxMessage(fixture.parentA, sent.id);
  assert.equal(view.eventId, fixture.matchA1);
  assert.equal(view.kind, "attendance_request");
});

test("sender audit records who sent the message without storing family emails", async () => {
  const sent = await sendClubMessage({
    actorUserId: fixture.managerA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Audit me",
    body: "Keep a trail.",
    audienceType: "club",
    policyId: fixture.policyA,
    linkUrl: "https://example.test/kit",
    linkLabel: "Kit list",
  });

  const audits = await db.select().from(clubMessageAudits).where(eq(clubMessageAudits.messageId, sent.id));
  assert.equal(audits.length >= 1, true);
  assert.equal(audits[0]?.actorUserId, fixture.managerA);
  assert.equal(JSON.stringify(audits).includes(fixture.parentAEmail), false);

  const senderView = (await listSentMessages(fixture.managerA)).find((item) => item.id === sent.id);
  assert.ok(senderView);
  assert.equal(JSON.stringify(senderView).includes(fixture.parentAEmail), false);
  assert.equal(senderView?.policyId, fixture.policyA);
  assert.equal(senderView?.linkUrl, "https://example.test/kit");
});

function isForbidden(error: unknown) {
  return error instanceof MessagingError && error.statusCode === 403;
}

test("a secretary can send club, team, child and package messages and attach a policy", async () => {
  const clubSend = await sendClubMessage({
    actorUserId: fixture.secretaryA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Secretary club note",
    body: "Registration evening is Thursday.",
    audienceType: "club",
    policyId: fixture.policyA,
  });
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === clubSend.id), true);

  const teamSend = await sendClubMessage({
    actorUserId: fixture.secretaryA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Secretary team note",
    body: "U10 photos are on Friday.",
    audienceType: "teams",
    teamIds: [fixture.teamA1],
  });
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === teamSend.id), true);

  const childSend = await sendClubMessage({
    actorUserId: fixture.secretaryA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Secretary child note",
    body: "Please return Ava's form.",
    audienceType: "children",
    playerIds: [fixture.childA1],
  });
  const childRecipients = (await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, childSend.id)))
    .map((row) => row.userId)
    .sort();
  assert.deepEqual(childRecipients, [fixture.parentA, fixture.secondGuardianA].sort());

  const packageSend = await sendClubMessage({
    actorUserId: fixture.secretaryA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Secretary package note",
    body: "Gold membership workshop.",
    audienceType: "package",
    packageId: fixture.packageA,
  });
  assert.deepEqual(
    (await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, packageSend.id))).map((row) => row.userId),
    [fixture.parentPackage],
  );
});

test("a coach assigned to two teams can message those teams and their children, but not the whole club or a package", async () => {
  const options = await getComposeOptions(fixture.coachBothTeams, fixture.clubA);
  assert.deepEqual(options.teams.map((team) => team.id).sort(), [fixture.teamA1, fixture.teamA2].sort());
  assert.equal(options.players.some((player) => player.id === fixture.childA1), true);
  assert.equal(options.players.some((player) => player.id === fixture.childA2), true);
  assert.equal(options.players.some((player) => player.id === fixture.childB), false);
  assert.equal(options.canSendClubWide, false);
  assert.equal(options.canTargetChildren, true);
  assert.equal(options.canTargetPackage, false);

  const teamSend = await sendClubMessage({
    actorUserId: fixture.coachBothTeams,
    clubId: fixture.clubA,
    kind: "general",
    title: "Two-team futsal note",
    body: "Futsal starts at 18:00.",
    audienceType: "teams",
    teamIds: [fixture.teamA2],
  });
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === teamSend.id), true);

  const childSend = await sendClubMessage({
    actorUserId: fixture.coachBothTeams,
    clubId: fixture.clubA,
    kind: "general",
    title: "Two-team child note",
    body: "Cara is in the development group.",
    audienceType: "children",
    playerIds: [fixture.childA2],
  });
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === childSend.id), true);

  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.coachBothTeams,
      clubId: fixture.clubA,
      kind: "general",
      title: "Two-team club note",
      body: "Should not send.",
      audienceType: "club",
    }),
    isForbidden,
  );
  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.coachBothTeams,
      clubId: fixture.clubA,
      kind: "general",
      title: "Two-team package note",
      body: "Should not send.",
      audienceType: "package",
      packageId: fixture.packageA,
    }),
    isForbidden,
  );
});

test("a coach assigned to one team cannot message or list another team in the same club", async () => {
  const options = await getComposeOptions(fixture.coachA1, fixture.clubA);
  assert.deepEqual(options.teams.map((team) => team.id), [fixture.teamA1]);
  assert.equal(options.players.some((player) => player.id === fixture.childA1), true);
  assert.equal(options.players.some((player) => player.id === fixture.childA2), false);

  const childSend = await sendClubMessage({
    actorUserId: fixture.coachA1,
    clubId: fixture.clubA,
    kind: "general",
    title: "Assigned child note",
    body: "Please bring Ava's water bottle.",
    audienceType: "children",
    playerIds: [fixture.childA1],
  });
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === childSend.id), true);

  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.coachA1,
      clubId: fixture.clubA,
      kind: "general",
      title: "Unassigned team note",
      body: "Should not send.",
      audienceType: "teams",
      teamIds: [fixture.teamA2],
    }),
    isForbidden,
  );
  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.coachA1,
      clubId: fixture.clubA,
      kind: "general",
      title: "Unassigned child note",
      body: "Should not send.",
      audienceType: "children",
      playerIds: [fixture.childA2],
    }),
    isForbidden,
  );
});

test("a welfare officer can message the club, a team and a child, but not a membership package", async () => {
  const clubSend = await sendClubMessage({
    actorUserId: fixture.welfareA,
    clubId: fixture.clubA,
    kind: "urgent",
    title: "Welfare club notice",
    body: "Please review the updated safeguarding contact route.",
    audienceType: "club",
  });
  assert.equal((await listInboxMessages(fixture.parentA)).some((item) => item.id === clubSend.id), true);

  await sendClubMessage({
    actorUserId: fixture.welfareA,
    clubId: fixture.clubA,
    kind: "general",
    title: "Welfare child notice",
    body: "Please contact the welfare officer.",
    audienceType: "children",
    playerIds: [fixture.childA1],
  });

  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.welfareA,
      clubId: fixture.clubA,
      kind: "general",
      title: "Welfare package note",
      body: "Should not send.",
      audienceType: "package",
      packageId: fixture.packageA,
    }),
    isForbidden,
  );
});

test("finance staff can message families on a membership package and cannot send club-wide", async () => {
  const packageSend = await sendClubMessage({
    actorUserId: fixture.financeA,
    clubId: fixture.clubA,
    kind: "reminder",
    title: "Package payment reminder",
    body: "The next instalment is due on Friday.",
    audienceType: "package",
    packageId: fixture.packageA,
    scheduledAt: new Date(Date.now() - 1000),
  });
  assert.deepEqual(
    (await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, packageSend.id))).map((row) => row.userId),
    [fixture.parentPackage],
  );

  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.financeA,
      clubId: fixture.clubA,
      kind: "general",
      title: "Finance club note",
      body: "Should not send.",
      audienceType: "club",
    }),
    isForbidden,
  );
  await assert.rejects(
    () => sendClubMessage({
      actorUserId: fixture.financeA,
      clubId: fixture.clubA,
      kind: "general",
      title: "Finance child note",
      body: "Should not send.",
      audienceType: "children",
      playerIds: [fixture.childA1],
    }),
    isForbidden,
  );
});
