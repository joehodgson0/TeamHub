import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { Expo, type ExpoPushMessage, type ExpoPushTicket } from "expo-server-sdk";
import { db } from "../db";
import {
  clubMessageDeliveries,
  clubMessages,
  devicePushTokens,
  pushTickets,
  userNotificationPreferences,
  registerPushTokenSchema,
  unregisterPushTokenSchema,
  notificationPreferencesSchema,
  type ClubMessage,
  type ClubMessageDelivery,
  type DevicePushToken,
} from "@shared/schema";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  shouldDeliverPushForKind,
  type NotificationPreferences,
} from "@shared/push-notification-rules";
import { loadActor } from "./clubAccess";

export class PushNotificationError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

export type ExpoPushClient = {
  isConfigured: () => boolean;
  send: (messages: ExpoPushMessage[]) => Promise<ExpoPushTicket[]>;
  getReceipts: (ticketIds: string[]) => Promise<Record<string, { status: "ok" | "error"; details?: { error?: string } }>>;
};

let testClient: ExpoPushClient | null = null;
let loggedUnconfigured = false;

export function setExpoPushClientForTests(client: ExpoPushClient | null) {
  testClient = client;
}

function envFlagEnabled(value: string | undefined): boolean {
  return value === "1" || value === "true" || value === "yes";
}

export function isExpoPushConfigured(): boolean {
  if (testClient) return testClient.isConfigured();
  return Boolean(process.env.EXPO_ACCESS_TOKEN) || envFlagEnabled(process.env.EXPO_PUSH_ENABLED);
}

function createLiveClient(): ExpoPushClient {
  const expo = new Expo({
    accessToken: process.env.EXPO_ACCESS_TOKEN,
  });
  return {
    isConfigured: () => isExpoPushConfigured(),
    send: async (messages) => {
      const tickets: ExpoPushTicket[] = [];
      for (const chunk of expo.chunkPushNotifications(messages)) {
        tickets.push(...await expo.sendPushNotificationsAsync(chunk));
      }
      return tickets;
    },
    getReceipts: async (ticketIds) => {
      const receipts: Record<string, { status: "ok" | "error"; details?: { error?: string } }> = {};
      for (const chunk of expo.chunkPushNotificationReceiptIds(ticketIds)) {
        const result = await expo.getPushNotificationReceiptsAsync(chunk);
        for (const [ticketId, receipt] of Object.entries(result)) {
          receipts[ticketId] = {
            status: receipt.status,
            details: receipt.status === "error" ? { error: receipt.details?.error } : undefined,
          };
        }
      }
      return receipts;
    },
  };
}

function getClient(): ExpoPushClient {
  return testClient ?? createLiveClient();
}

function isValidExpoPushToken(token: string): boolean {
  return Expo.isExpoPushToken(token);
}

async function requireActor(actorUserId: string) {
  const actor = await loadActor(actorUserId);
  if (!actor) throw new PushNotificationError("Unauthorized", 401);
  return actor;
}

export async function registerDevicePushToken(input: {
  actorUserId: string;
  deviceId: string;
  expoPushToken: string;
  platform: string;
}): Promise<DevicePushToken> {
  await requireActor(input.actorUserId);
  const parsed = registerPushTokenSchema.safeParse({
    deviceId: input.deviceId,
    expoPushToken: input.expoPushToken,
    platform: input.platform,
  });
  if (!parsed.success) {
    throw new PushNotificationError("A valid device ID, Expo push token and platform are required", 400);
  }
  if (!isValidExpoPushToken(parsed.data.expoPushToken)) {
    throw new PushNotificationError("A valid device ID, Expo push token and platform are required", 400);
  }

  const now = new Date();
  await db.delete(devicePushTokens).where(eq(devicePushTokens.expoPushToken, parsed.data.expoPushToken));

  const [existing] = await db.select().from(devicePushTokens).where(and(
    eq(devicePushTokens.userId, input.actorUserId),
    eq(devicePushTokens.deviceId, parsed.data.deviceId),
  )).limit(1);

  if (existing) {
    const [updated] = await db.update(devicePushTokens).set({
      expoPushToken: parsed.data.expoPushToken,
      platform: parsed.data.platform,
      updatedAt: now,
      lastSeenAt: now,
    }).where(eq(devicePushTokens.id, existing.id)).returning();
    return updated;
  }

  const [created] = await db.insert(devicePushTokens).values({
    id: `pushtok_${randomUUID()}`,
    userId: input.actorUserId,
    deviceId: parsed.data.deviceId,
    expoPushToken: parsed.data.expoPushToken,
    platform: parsed.data.platform,
    createdAt: now,
    updatedAt: now,
    lastSeenAt: now,
  }).returning();
  return created;
}

export async function unregisterDevicePushToken(input: {
  actorUserId: string;
  deviceId: string;
}): Promise<void> {
  await requireActor(input.actorUserId);
  const parsed = unregisterPushTokenSchema.safeParse({ deviceId: input.deviceId });
  if (!parsed.success) {
    throw new PushNotificationError("A valid device ID is required", 400);
  }
  await db.delete(devicePushTokens).where(and(
    eq(devicePushTokens.userId, input.actorUserId),
    eq(devicePushTokens.deviceId, parsed.data.deviceId),
  ));
}

export async function getNotificationPreferences(actorUserId: string): Promise<NotificationPreferences> {
  await requireActor(actorUserId);
  const [row] = await db.select().from(userNotificationPreferences)
    .where(eq(userNotificationPreferences.userId, actorUserId))
    .limit(1);
  if (!row) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  return { muteGeneral: row.muteGeneral };
}

export async function updateNotificationPreferences(
  actorUserId: string,
  input: unknown,
): Promise<NotificationPreferences> {
  await requireActor(actorUserId);
  const parsed = notificationPreferencesSchema.safeParse(input);
  if (!parsed.success) {
    throw new PushNotificationError("Notification preferences are invalid", 400);
  }
  const now = new Date();
  await db.insert(userNotificationPreferences).values({
    userId: actorUserId,
    muteGeneral: parsed.data.muteGeneral,
    updatedAt: now,
  }).onConflictDoUpdate({
    target: userNotificationPreferences.userId,
    set: {
      muteGeneral: parsed.data.muteGeneral,
      updatedAt: now,
    },
  });
  return { muteGeneral: parsed.data.muteGeneral };
}

async function tokensForUser(userId: string): Promise<DevicePushToken[]> {
  return db.select().from(devicePushTokens).where(eq(devicePushTokens.userId, userId));
}

function pushBody(message: ClubMessage): string {
  const trimmed = message.body.trim();
  return trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed;
}

export async function deliverPushForMessage(messageId: string): Promise<void> {
  const [message] = await db.select().from(clubMessages).where(eq(clubMessages.id, messageId)).limit(1);
  if (!message) return;

  const deliveries: ClubMessageDelivery[] = await db.select().from(clubMessageDeliveries).where(and(
    eq(clubMessageDeliveries.messageId, messageId),
    eq(clubMessageDeliveries.channel, "push"),
  ));

  if (!isExpoPushConfigured()) {
    if (!loggedUnconfigured) {
      console.log("[push] Expo push is not configured; queued deliveries will wait");
      loggedUnconfigured = true;
    }
    return;
  }

  const client = getClient();
  for (const delivery of deliveries) {
    if (delivery.status === "sent" || delivery.status === "read") continue;
    const preferences = await getNotificationPreferences(delivery.recipientUserId);
    if (!shouldDeliverPushForKind(message.kind, preferences)) {
      await db.update(clubMessageDeliveries).set({
        status: "sent",
        attemptCount: delivery.attemptCount + 1,
        sentAt: new Date(),
        lastError: "Muted general notifications",
      }).where(eq(clubMessageDeliveries.id, delivery.id));
      continue;
    }

    const tokens = await tokensForUser(delivery.recipientUserId);
    if (tokens.length === 0) {
      await db.update(clubMessageDeliveries).set({
        status: "sent",
        attemptCount: delivery.attemptCount + 1,
        sentAt: new Date(),
        lastError: "No registered device",
      }).where(eq(clubMessageDeliveries.id, delivery.id));
      continue;
    }

    const messages: ExpoPushMessage[] = tokens.map((token) => ({
      to: token.expoPushToken,
      sound: "default",
      title: message.title,
      body: pushBody(message),
      data: {
        messageId: message.id,
        kind: message.kind,
        eventId: message.eventId,
      },
    }));

    try {
      const tickets = await client.send(messages);
      const ticketIds: string[] = [];
      for (let index = 0; index < tokens.length; index += 1) {
        const ticket = tickets[index];
        const token = tokens[index];
        if (ticket?.status === "ok") {
          ticketIds.push(ticket.id);
          await db.insert(pushTickets).values({
            id: `pushticket_${randomUUID()}`,
            deliveryId: delivery.id,
            expoPushToken: token.expoPushToken,
            ticketId: ticket.id,
            status: "pending",
          });
        } else {
          const error = ticket && ticket.status === "error" ? ticket.details?.error || ticket.message : "Push send failed";
          await db.insert(pushTickets).values({
            id: `pushticket_${randomUUID()}`,
            deliveryId: delivery.id,
            expoPushToken: token.expoPushToken,
            ticketId: null,
            status: "error",
            lastError: error,
            checkedAt: new Date(),
          });
          if (error === "DeviceNotRegistered") {
            await db.delete(devicePushTokens).where(eq(devicePushTokens.expoPushToken, token.expoPushToken));
          }
        }
      }

      await db.update(clubMessageDeliveries).set({
        status: ticketIds.length > 0 ? "sent" : "failed",
        attemptCount: delivery.attemptCount + 1,
        sentAt: ticketIds.length > 0 ? new Date() : null,
        providerMessageId: ticketIds[0] ?? null,
        lastError: ticketIds.length > 0 ? null : "Push send failed",
      }).where(eq(clubMessageDeliveries.id, delivery.id));
    } catch (error) {
      console.error("[push] Send failed for delivery", delivery.id);
      await db.update(clubMessageDeliveries).set({
        status: "failed",
        attemptCount: delivery.attemptCount + 1,
        lastError: "Push send failed",
      }).where(eq(clubMessageDeliveries.id, delivery.id));
    }
  }
}

export async function processQueuedPushDeliveries(): Promise<{ processed: number }> {
  if (!isExpoPushConfigured()) {
    if (!loggedUnconfigured) {
      console.log("[push] Expo push is not configured; queued deliveries will wait");
      loggedUnconfigured = true;
    }
    return { processed: 0 };
  }

  const queued: ClubMessageDelivery[] = await db.select().from(clubMessageDeliveries).where(and(
    eq(clubMessageDeliveries.channel, "push"),
    eq(clubMessageDeliveries.status, "queued"),
  ));
  const messageIds = [...new Set(queued.map((row) => row.messageId))];
  for (const messageId of messageIds) {
    await deliverPushForMessage(messageId);
  }
  return { processed: queued.length };
}

export async function processPushReceipts(): Promise<{ checked: number; droppedTokens: number }> {
  if (!isExpoPushConfigured()) return { checked: 0, droppedTokens: 0 };

  const pending: Array<typeof pushTickets.$inferSelect> = await db.select().from(pushTickets).where(eq(pushTickets.status, "pending"));
  const ticketIds = pending
    .map((row: { ticketId: string | null }) => row.ticketId)
    .filter((id: string | null): id is string => Boolean(id));
  if (ticketIds.length === 0) return { checked: 0, droppedTokens: 0 };

  const receipts = await getClient().getReceipts(ticketIds);
  let droppedTokens = 0;
  for (const ticket of pending) {
    if (!ticket.ticketId) continue;
    const receipt = receipts[ticket.ticketId];
    if (!receipt) continue;
    const error = receipt.status === "error" ? receipt.details?.error || "Receipt error" : null;
    await db.update(pushTickets).set({
      status: receipt.status,
      lastError: error,
      checkedAt: new Date(),
    }).where(eq(pushTickets.id, ticket.id));
    if (error === "DeviceNotRegistered") {
      await db.delete(devicePushTokens).where(eq(devicePushTokens.expoPushToken, ticket.expoPushToken));
      droppedTokens += 1;
    }
  }
  return { checked: pending.length, droppedTokens };
}

let intervalHandle: NodeJS.Timeout | null = null;

export function startPushDeliveryService(intervalMs = 60 * 1000): void {
  if (intervalHandle) return;
  const sweep = () => {
    processQueuedPushDeliveries()
      .then(() => processPushReceipts())
      .catch((error) => console.error("[push] Sweep failed:", error));
  };
  sweep();
  intervalHandle = setInterval(sweep, intervalMs);
  console.log(`[push] Started (interval: ${intervalMs}ms)`);
}
