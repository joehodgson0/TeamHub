import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";
process.env.NODE_ENV = "test";

const { db } = await import("../db.ts");
const {
  clubMemberships,
  clubMessageDeliveries,
  clubs,
  devicePushTokens,
  events,
  playerRegistrations,
  teams,
  userNotificationPreferences,
  users,
} = await import("@shared/schema");
const { startPlayerRegistration } = await import("./registrationService.ts");
const { sendClubMessage } = await import("./messagingService.ts");
const {
  PushNotificationError,
  getNotificationPreferences,
  processQueuedPushDeliveries,
  processPushReceipts,
  registerDevicePushToken,
  setExpoPushClientForTests,
  unregisterDevicePushToken,
  updateNotificationPreferences,
} = await import("./pushNotificationService.ts");

type SentPush = {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
};

const sentPushes: SentPush[] = [];
const receiptResults = new Map<string, { status: "ok" | "error"; details?: { error?: string } }>();

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA1: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentMuted: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  coachA1: `user_${randomUUID()}`,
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

before(async () => {
  setExpoPushClientForTests({
    isConfigured: () => true,
    send: async (messages) => {
      return messages.map((message, index) => {
        sentPushes.push({
          to: String(message.to),
          title: String(message.title || ""),
          body: String(message.body || ""),
          data: (message.data || {}) as Record<string, unknown>,
        });
        return { status: "ok" as const, id: `ticket_${sentPushes.length}_${index}` };
      });
    },
    getReceipts: async (ticketIds) => {
      const receipts: Record<string, { status: "ok" | "error"; details?: { error?: string } }> = {};
      for (const ticketId of ticketIds) {
        receipts[ticketId] = receiptResults.get(ticketId) || { status: "ok" };
      }
      return receipts;
    },
  });

  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  await db.insert(clubs).values([
    { id: ids.clubA, name: "Club A", code: `PA${suffix}` },
    { id: ids.clubB, name: "Club B", code: `PB${suffix}` },
  ]);
  await db.insert(teams).values([
    { id: ids.teamA1, name: "Academy U10", ageGroup: "U10", code: `A1${suffix}`, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamB, name: "Club B U10", ageGroup: "U10", code: `TB${suffix}`, clubId: ids.clubB, playerIds: [] },
  ]);
  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentMuted, `parent-muted-${ids.parentMuted}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.coachA1, `coach-a1-${ids.coachA1}@example.test`, ["coach"], ids.clubA, [ids.teamA1]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);

  const childA = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: `A1${suffix}`,
  });
  const childMuted = await startPlayerRegistration({
    parentUserId: ids.parentMuted,
    name: "Ben Mute",
    dateOfBirth: new Date("2016-05-12"),
    teamCode: `A1${suffix}`,
  });
  await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Drew Ellis",
    dateOfBirth: new Date("2016-01-20"),
    teamCode: `TB${suffix}`,
  });
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childA.player.id));
  await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).where(eq(playerRegistrations.playerId, childMuted.player.id));

  const start = new Date(Date.now() + 36 * 60 * 60 * 1000);
  await db.insert(events).values({
    id: `event_${randomUUID()}`,
    type: "training",
    location: "Pitch 1",
    startTime: start,
    endTime: new Date(start.getTime() + 60 * 60 * 1000),
    teamId: ids.teamA1,
    clubId: ids.clubA,
  });
});

after(async () => {
  setExpoPushClientForTests(null);
});

test("a parent registers a device token for their own account only", async () => {
  const registered = await registerDevicePushToken({
    actorUserId: ids.parentA,
    deviceId: "iphone-parent-a",
    expoPushToken: "ExponentPushToken[parentAaaaaaaaaaaaaaaa]",
    platform: "ios",
  });
  assert.equal(registered.userId, ids.parentA);
  assert.equal(registered.deviceId, "iphone-parent-a");

  const rows = await db.select().from(devicePushTokens).where(eq(devicePushTokens.userId, ids.parentA));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].expoPushToken, "ExponentPushToken[parentAaaaaaaaaaaaaaaa]");

  await assert.rejects(
    () => registerDevicePushToken({
      actorUserId: ids.parentA,
      deviceId: "iphone-parent-a",
      expoPushToken: "not-a-token",
      platform: "ios",
    }),
    (error: unknown) => error instanceof PushNotificationError && error.statusCode === 400,
  );
});

test("a user cannot unregister another user's device token", async () => {
  await registerDevicePushToken({
    actorUserId: ids.parentMuted,
    deviceId: "android-muted",
    expoPushToken: "ExponentPushToken[parentMutedaaaaaaaaaa]",
    platform: "android",
  });

  await unregisterDevicePushToken({
    actorUserId: ids.parentA,
    deviceId: "android-muted",
  });

  const remaining = await db.select().from(devicePushTokens).where(and(
    eq(devicePushTokens.userId, ids.parentMuted),
    eq(devicePushTokens.deviceId, "android-muted"),
  ));
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].expoPushToken, "ExponentPushToken[parentMutedaaaaaaaaaa]");
});

test("notification preferences default to receiving general messages", async () => {
  const prefs = await getNotificationPreferences(ids.parentA);
  assert.equal(prefs.muteGeneral, false);

  const stored = await db.select().from(userNotificationPreferences).where(eq(userNotificationPreferences.userId, ids.parentA));
  assert.equal(stored.length, 0);

  const updated = await updateNotificationPreferences(ids.parentMuted, { muteGeneral: true });
  assert.equal(updated.muteGeneral, true);
});

test("urgent messages push every recipient with a token, including users who muted general messages", async () => {
  sentPushes.length = 0;
  await registerDevicePushToken({
    actorUserId: ids.parentA,
    deviceId: "iphone-parent-a",
    expoPushToken: "ExponentPushToken[parentAaaaaaaaaaaaaaaa]",
    platform: "ios",
  });
  await registerDevicePushToken({
    actorUserId: ids.parentMuted,
    deviceId: "android-muted",
    expoPushToken: "ExponentPushToken[parentMutedaaaaaaaaaa]",
    platform: "android",
  });
  await registerDevicePushToken({
    actorUserId: ids.parentB,
    deviceId: "iphone-parent-b",
    expoPushToken: "ExponentPushToken[parentBbbbbbbbbbbbbbb]",
    platform: "ios",
  });

  const sent = await sendClubMessage({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    kind: "urgent",
    title: "Pitch closed",
    body: "Tonight is cancelled.",
    audienceType: "club",
    sendEmail: false,
  });
  await processQueuedPushDeliveries();

  const tokens = sentPushes.map((push) => push.to).sort();
  assert.deepEqual(tokens, [
    "ExponentPushToken[parentAaaaaaaaaaaaaaaa]",
    "ExponentPushToken[parentMutedaaaaaaaaaa]",
  ]);
  assert.equal(sentPushes.every((push) => push.data.messageId === sent.id), true);
  assert.equal(sentPushes.some((push) => push.to.includes("parentB")), false);

  const deliveries = await db.select().from(clubMessageDeliveries).where(eq(clubMessageDeliveries.messageId, sent.id));
  const parentPush = deliveries.find((row) => row.recipientUserId === ids.parentA && row.channel === "push");
  const otherClubPush = deliveries.find((row) => row.recipientUserId === ids.parentB && row.channel === "push");
  assert.equal(parentPush?.status, "sent");
  assert.equal(otherClubPush, undefined);
});

test("a muted parent does not receive a general message push", async () => {
  sentPushes.length = 0;
  const sent = await sendClubMessage({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    kind: "general",
    title: "Club photo day",
    body: "Photos are on Saturday.",
    audienceType: "club",
    sendEmail: false,
  });
  await processQueuedPushDeliveries();

  const tokens = sentPushes.map((push) => push.to).sort();
  assert.equal(tokens.includes("ExponentPushToken[parentAaaaaaaaaaaaaaaa]"), true);
  assert.equal(tokens.includes("ExponentPushToken[parentMutedaaaaaaaaaa]"), false);

  const deliveries = await db.select().from(clubMessageDeliveries).where(eq(clubMessageDeliveries.messageId, sent.id));
  const mutedPush = deliveries.find((row) => row.recipientUserId === ids.parentMuted && row.channel === "push");
  assert.equal(mutedPush?.status, "sent");
  assert.equal(mutedPush?.lastError, "Muted general notifications");
});

test("an invalid Expo receipt drops the device token", async () => {
  sentPushes.length = 0;
  receiptResults.clear();
  const sent = await sendClubMessage({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    kind: "reminder",
    title: "Training reminder",
    body: "Training starts at 6.",
    audienceType: "teams",
    teamIds: [ids.teamA1],
    scheduledAt: new Date(Date.now() - 1000),
    sendEmail: false,
  });
  await processQueuedPushDeliveries();
  const ticket = [...sentPushes].find((push) => push.to.includes("parentA"));
  assert.ok(ticket);

  const deliveries = await db.select().from(clubMessageDeliveries).where(eq(clubMessageDeliveries.messageId, sent.id));
  const parentPush = deliveries.find((row) => row.recipientUserId === ids.parentA && row.channel === "push");
  assert.ok(parentPush?.providerMessageId);
  receiptResults.set(parentPush!.providerMessageId!, {
    status: "error",
    details: { error: "DeviceNotRegistered" },
  });

  await processPushReceipts();

  const remaining = await db.select().from(devicePushTokens).where(eq(devicePushTokens.expoPushToken, "ExponentPushToken[parentAaaaaaaaaaaaaaaa]"));
  assert.equal(remaining.length, 0);
});

test("push sending stays queued and does not throw when Expo is not configured", async () => {
  setExpoPushClientForTests({
    isConfigured: () => false,
    send: async () => {
      throw new Error("Expo should not be called when push is unconfigured");
    },
    getReceipts: async () => ({}),
  });

  const sent = await sendClubMessage({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    kind: "urgent",
    title: "Unconfigured push",
    body: "This should stay queued.",
    audienceType: "club",
    sendEmail: false,
  });
  await processQueuedPushDeliveries();

  const deliveries = await db.select().from(clubMessageDeliveries).where(eq(clubMessageDeliveries.messageId, sent.id));
  const parentPush = deliveries.find((row) => row.recipientUserId === ids.parentMuted && row.channel === "push");
  assert.equal(parentPush?.status, "queued");
});
