import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { getEmailProvider } from "../email";
import { isMatchEvent } from "@shared/trialist-event-access";
import {
  clubMemberships,
  clubMessageAudits,
  clubMessageDeliveries,
  clubMessageRecipients,
  clubMessages,
  clubPolicies,
  events,
  membershipPackages,
  membershipPackageVersions,
  membershipSubscriptions,
  playerGuardians,
  playerRegistrations,
  players,
  teams,
  users,
  type ClubMembership,
  type ClubMessage,
  type ClubMessageDelivery,
  type ClubMessageKind,
  type ClubMessageRecipient,
  type Event,
  type MembershipPackage,
  type MembershipPackageVersion,
  type MembershipSubscription,
  type Player,
  type PlayerGuardian,
  type PlayerRegistration,
  type SendClubMessage,
  type Team,
  type User,
  POST_LIKE_MESSAGE_KINDS,
} from "@shared/schema";
import {
  canAttachMessagePolicy,
  canSendAnyClubMessage,
  canSendClubMessageAudience,
  isClubWideStaffRole,
} from "@shared/staff-permissions";
import { isAssignedCoach, isClubStaff, isClubWideStaff, loadActor, membershipRolesForClub } from "./clubAccess";
import { deliverPushForMessage } from "./pushNotificationService";

const DELIVERY_CHANNELS = ["inbox", "email", "push"] as const;
const CURRENT_SUBSCRIPTION_STATUSES = ["active", "paused", "cancel_pending"] as const;

export class MessagingError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

type RecipientMap = Map<string, Set<string>>;

export type InboxMessageSummary = {
  id: string;
  kind: ClubMessageKind;
  title: string;
  unread: boolean;
  senderName: string;
  sentAt: string | null;
  createdAt: string;
  audienceType: ClubMessage["audienceType"];
  teamIds: string[];
  body: string;
};

export type FeedMessage = InboxMessageSummary & {
  sentAt: string | null;
};

export type MessageView = {
  id: string;
  clubId: string;
  kind: ClubMessageKind;
  title: string;
  body: string;
  unread: boolean;
  senderName: string;
  senderRole: string;
  audienceType: ClubMessage["audienceType"];
  policyId: string | null;
  policyTitle: string | null;
  linkUrl: string | null;
  linkLabel: string | null;
  eventId: string | null;
  event: { id: string; type: string; startTime: string; location: string } | null;
  scheduledAt: string | null;
  sentAt: string | null;
  createdAt: string;
  status: ClubMessage["status"];
};

export type SentMessageSummary = MessageView & {
  recipientCount: number;
  unreadCount: number;
  delivery: { queued: number; sent: number; failed: number; read: number };
};

function senderRoleFor(actor: User, clubId: string): string {
  const roles = membershipRolesForClub(actor, clubId);
  const preferred = ["admin", "clubManager", "secretary", "welfareOfficer", "finance", "coach"];
  return preferred.find((role) => roles.includes(role)) || roles[0] || "staff";
}

function actorMessageRoles(actor: User, clubId: string): string[] {
  return membershipRolesForClub(actor, clubId);
}

function canMessageClubTeam(actor: User, clubId: string, teamId: string): boolean {
  if (!canSendClubMessageAudience(actorMessageRoles(actor, clubId), "teams")) return false;
  if (isClubWideStaff(actor, clubId) || isClubStaff(actor, clubId)) return true;
  return isAssignedCoach(actor, teamId);
}

function displayName(user: { firstName?: string | null; lastName?: string | null; email?: string | null }): string {
  const name = `${user.firstName || ""} ${user.lastName || ""}`.trim();
  return name || "Club staff";
}

async function requireActor(actorUserId: string): Promise<User> {
  const actor = await loadActor(actorUserId);
  if (!actor) throw new MessagingError("Unauthorized", 401);
  return actor;
}

function actorClubId(actor: User, requested?: string): string {
  const clubId = requested || actor.activeClubId || actor.clubId;
  if (!clubId) throw new MessagingError("Club scope is required", 400);
  return clubId;
}

async function clubTeamIds(clubId: string): Promise<string[]> {
  const rows: Array<{ id: string }> = await db.select({ id: teams.id }).from(teams).where(eq(teams.clubId, clubId));
  return rows.map((row) => row.id);
}

async function assertTeamsInClub(clubId: string, teamIds: string[]) {
  if (teamIds.length === 0) throw new MessagingError("Select at least one team", 400);
  const rows: Team[] = await db.select().from(teams).where(inArray(teams.id, teamIds));
  if (rows.length !== teamIds.length || rows.some((team) => team.clubId !== clubId)) {
    throw new MessagingError("One or more teams are outside this club", 403);
  }
}

async function playerClubId(playerId: string): Promise<{ playerId: string; teamId: string; clubId: string }> {
  const [player]: Player[] = await db.select().from(players).where(eq(players.id, playerId)).limit(1);
  if (!player) throw new MessagingError("Child not found", 404);
  const [team]: Team[] = await db.select().from(teams).where(eq(teams.id, player.teamId)).limit(1);
  if (!team) throw new MessagingError("Team not found", 404);
  return { playerId: player.id, teamId: team.id, clubId: team.clubId };
}

async function membershipByPlayer(playerIds: string[]): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  if (playerIds.length === 0) return result;
  const rows: PlayerRegistration[] = await db.select().from(playerRegistrations).where(inArray(playerRegistrations.playerId, playerIds));
  for (const playerId of playerIds) result.set(playerId, null);
  for (const row of rows) {
    if (row.membershipStatus === "trialist" && row.trialExpiresAt && row.trialExpiresAt.getTime() < Date.now()) {
      result.set(row.playerId, "expired_trialist");
    } else {
      result.set(row.playerId, row.membershipStatus);
    }
  }
  return result;
}

function addRecipient(map: RecipientMap, userId: string, playerId?: string) {
  const current = map.get(userId) ?? new Set<string>();
  if (playerId) current.add(playerId);
  map.set(userId, current);
}

async function guardiansForPlayers(playerIds: string[]): Promise<Array<{ playerId: string; userId: string }>> {
  if (playerIds.length === 0) return [];
  const playerRows: Player[] = await db.select().from(players).where(inArray(players.id, playerIds));
  const guardianRows: PlayerGuardian[] = await db.select().from(playerGuardians).where(inArray(playerGuardians.playerId, playerIds));
  const links: Array<{ playerId: string; userId: string }> = [];
  for (const player of playerRows) {
    links.push({ playerId: player.id, userId: player.parentId });
  }
  for (const row of guardianRows) {
    links.push({ playerId: row.playerId, userId: row.userId });
  }
  return links;
}

async function coachesForTeams(teamIds: string[]): Promise<string[]> {
  if (teamIds.length === 0) return [];
  const coachUsers: User[] = await db.select().from(users);
  const memberships: ClubMembership[] = await db.select().from(clubMemberships);
  const coachMemberIds = new Set(
    memberships.filter((membership) => membership.roles.includes("coach")).map((membership) => membership.userId),
  );
  return coachUsers
    .filter((user) => (user.roles?.includes("coach") || coachMemberIds.has(user.id))
      && (user.teamIds || []).some((teamId) => teamIds.includes(teamId)))
    .map((user) => user.id);
}

async function clubStaffUserIds(clubId: string): Promise<string[]> {
  const memberships: ClubMembership[] = await db.select().from(clubMemberships).where(eq(clubMemberships.clubId, clubId));
  const ids = new Set<string>();
  for (const membership of memberships) {
    if (membership.roles.some((role) => role === "coach" || isClubWideStaffRole(role) || role === "finance")) {
      ids.add(membership.userId);
    }
  }
  const clubUsers: User[] = await db.select().from(users);
  for (const user of clubUsers) {
    if ((user.clubId === clubId || user.activeClubId === clubId) && (
      user.roles?.some((role) => role === "coach" || role === "admin" || role === "finance" || isClubWideStaffRole(role))
    )) {
      ids.add(user.id);
    }
  }
  return [...ids];
}

async function authorizeSend(actor: User, clubId: string, input: SendClubMessage) {
  const roles = actorMessageRoles(actor, clubId);
  if (!canSendAnyClubMessage(roles)) {
    throw new MessagingError("You cannot send club messages", 403);
  }
  if (!canSendClubMessageAudience(roles, input.audienceType)) {
    throw new MessagingError("You cannot send to that audience", 403);
  }
  if (input.audienceType === "teams") {
    const teamIds = input.teamIds || [];
    await assertTeamsInClub(clubId, teamIds);
    if (teamIds.some((teamId) => !canMessageClubTeam(actor, clubId, teamId))) {
      throw new MessagingError("Coaches can message only their assigned teams", 403);
    }
  }
  if (input.audienceType === "children") {
    const playerIds = input.playerIds || [];
    for (const playerId of playerIds) {
      const info = await playerClubId(playerId);
      if (info.clubId !== clubId) throw new MessagingError("One or more children are outside this club", 403);
      if (!canMessageClubTeam(actor, clubId, info.teamId) && !(isClubWideStaff(actor, clubId) && canSendClubMessageAudience(actorMessageRoles(actor, clubId), "children"))) {
        throw new MessagingError("Coaches can message only children in their assigned teams", 403);
      }
    }
  }
}

async function resolveAudiencePlayers(clubId: string, input: SendClubMessage): Promise<string[]> {
  if (input.audienceType === "club") {
    const teamIds = await clubTeamIds(clubId);
    if (teamIds.length === 0) return [];
    const rows: Array<{ id: string }> = await db.select({ id: players.id }).from(players).where(inArray(players.teamId, teamIds));
    return rows.map((row) => row.id);
  }
  if (input.audienceType === "teams") {
    const teamIds = input.teamIds || [];
    await assertTeamsInClub(clubId, teamIds);
    const rows: Array<{ id: string }> = await db.select({ id: players.id }).from(players).where(inArray(players.teamId, teamIds));
    return rows.map((row) => row.id);
  }
  if (input.audienceType === "children") {
    const playerIds = input.playerIds || [];
    for (const playerId of playerIds) {
      const info = await playerClubId(playerId);
      if (info.clubId !== clubId) throw new MessagingError("One or more children are outside this club", 403);
    }
    return playerIds;
  }
  const packageId = input.packageId;
  if (!packageId) throw new MessagingError("Select a membership package", 400);
  const [pkg]: MembershipPackage[] = await db.select().from(membershipPackages).where(eq(membershipPackages.id, packageId)).limit(1);
  if (!pkg || pkg.clubId !== clubId) throw new MessagingError("Membership package not found", 404);
  const subscriptions: MembershipSubscription[] = await db.select().from(membershipSubscriptions).where(and(
    eq(membershipSubscriptions.packageId, packageId),
    eq(membershipSubscriptions.clubId, clubId),
  ));
  return subscriptions
    .filter((row) => CURRENT_SUBSCRIPTION_STATUSES.includes(row.status as typeof CURRENT_SUBSCRIPTION_STATUSES[number]))
    .map((row) => row.playerId);
}

async function resolveRecipients(params: {
  clubId: string;
  senderUserId: string;
  input: SendClubMessage;
  eventType?: string | null;
}): Promise<RecipientMap> {
  const playerIds = await resolveAudiencePlayers(params.clubId, params.input);
  const memberships = await membershipByPlayer(playerIds);
  const hideMatchDetails = isMatchEvent(params.eventType);
  const eligiblePlayerIds = playerIds.filter((playerId) => {
    if (!hideMatchDetails) return true;
    const membership = memberships.get(playerId);
    return membership !== "trialist" && membership !== "expired_trialist";
  });

  const recipients: RecipientMap = new Map();
  for (const link of await guardiansForPlayers(eligiblePlayerIds)) {
    addRecipient(recipients, link.userId, link.playerId);
  }

  if (params.input.audienceType === "club") {
    for (const userId of await clubStaffUserIds(params.clubId)) addRecipient(recipients, userId);
    for (const userId of await coachesForTeams(await clubTeamIds(params.clubId))) addRecipient(recipients, userId);
  } else if (params.input.audienceType === "teams") {
    for (const userId of await coachesForTeams(params.input.teamIds || [])) addRecipient(recipients, userId);
  }

  recipients.delete(params.senderUserId);
  return recipients;
}

async function writeAudit(messageId: string, actorUserId: string, action: "created" | "scheduled" | "sent", summary: Record<string, unknown>) {
  await db.insert(clubMessageAudits).values({
    id: `msgaudit_${randomUUID()}`,
    messageId,
    actorUserId,
    action,
    audienceSummary: summary,
  });
}

function shouldSendEmailCopy(message: Pick<ClubMessage, "kind" | "sendEmail">): boolean {
  if (typeof message.sendEmail === "boolean") return message.sendEmail;
  return !(POST_LIKE_MESSAGE_KINDS as readonly string[]).includes(message.kind);
}

function defaultSendEmail(kind: ClubMessage["kind"], requested?: boolean): boolean {
  if (typeof requested === "boolean") return requested;
  return !(POST_LIKE_MESSAGE_KINDS as readonly string[]).includes(kind);
}

async function persistRecipients(messageId: string, recipients: RecipientMap, sendEmail: boolean) {
  const channels = sendEmail ? DELIVERY_CHANNELS : DELIVERY_CHANNELS.filter((channel) => channel !== "email");
  for (const [userId, playerIds] of recipients) {
    await db.insert(clubMessageRecipients).values({
      id: `msgrecip_${randomUUID()}`,
      messageId,
      userId,
      playerIds: [...playerIds],
      inboxStatus: "unread",
    }).onConflictDoNothing();
    for (const channel of channels) {
      await db.insert(clubMessageDeliveries).values({
        id: `msgdel_${randomUUID()}`,
        messageId,
        recipientUserId: userId,
        channel,
        status: "queued",
      }).onConflictDoNothing();
    }
  }
}

function emailSubject(message: ClubMessage): string {
  if (message.kind === "urgent") return `URGENT: ${message.title}`;
  if (message.kind === "reminder") return `Reminder: ${message.title}`;
  if (message.kind === "attendance_request") return `Attendance request: ${message.title}`;
  if (message.kind === "match_report") return `Match report: ${message.title}`;
  if (message.kind === "team_update") return `Team update: ${message.title}`;
  if (message.kind === "kit_notice") return `Kit notice: ${message.title}`;
  if (message.kind === "event_notice") return `Event notice: ${message.title}`;
  return message.title;
}

function emailText(message: ClubMessage, policyTitle: string | null): string {
  const lines = [
    message.kind === "urgent" ? "This is an urgent club alert." : "You have a new club message.",
    "",
    message.title,
    "",
    message.body,
  ];
  if (policyTitle) lines.push("", `Policy: ${policyTitle}`);
  if (message.linkUrl) lines.push("", `${message.linkLabel || "Link"}: ${message.linkUrl}`);
  if (message.eventId) lines.push("", "This message is linked to a club event. Open your inbox to respond.");
  lines.push("", "Sign in to read this message in your inbox.");
  return lines.join("\n");
}

async function deliverMessage(messageId: string) {
  const [message]: ClubMessage[] = await db.select().from(clubMessages).where(eq(clubMessages.id, messageId)).limit(1);
  if (!message) return;
  if (message.status === "scheduled" && message.scheduledAt && message.scheduledAt.getTime() > Date.now()) {
    return;
  }

  await db.update(clubMessages).set({ status: "sending" }).where(eq(clubMessages.id, messageId));

  const recipients: ClubMessageRecipient[] = await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, messageId));
  if (recipients.length === 0) {
    const input: SendClubMessage = {
      kind: message.kind,
      title: message.title,
      body: message.body,
      audienceType: message.audienceType,
      teamIds: message.audienceTeamIds,
      playerIds: message.audiencePlayerIds,
      packageId: message.audiencePackageId,
      eventId: message.eventId,
    };
    let eventType: string | null = null;
    if (message.eventId) {
      const [event]: Event[] = await db.select().from(events).where(eq(events.id, message.eventId)).limit(1);
      eventType = event?.type ?? null;
    }
    const resolved = await resolveRecipients({
      clubId: message.clubId,
      senderUserId: message.senderUserId,
      input,
      eventType,
    });
    await persistRecipients(messageId, resolved, shouldSendEmailCopy(message));
  }

  const deliveries: ClubMessageDelivery[] = await db.select().from(clubMessageDeliveries).where(eq(clubMessageDeliveries.messageId, messageId));
  const policy = message.policyId
    ? (await db.select().from(clubPolicies).where(eq(clubPolicies.id, message.policyId)).limit(1))[0]
    : undefined;

  for (const delivery of deliveries) {
    if (delivery.status === "sent" || delivery.status === "read") continue;

    if (delivery.channel === "inbox") {
      await db.update(clubMessageDeliveries).set({
        status: "sent",
        attemptCount: delivery.attemptCount + 1,
        sentAt: new Date(),
        lastError: null,
      }).where(eq(clubMessageDeliveries.id, delivery.id));
      continue;
    }

    if (delivery.channel === "push") {
      continue;
    }

    const recipient = await storage.getUser(delivery.recipientUserId);
    if (!recipient?.email) {
      await db.update(clubMessageDeliveries).set({
        status: "failed",
        attemptCount: delivery.attemptCount + 1,
        lastError: "No email on file",
      }).where(eq(clubMessageDeliveries.id, delivery.id));
      continue;
    }

    const result = await getEmailProvider().sendEmail({
      to: recipient.email,
      subject: emailSubject(message),
      text: emailText(message, policy?.title ?? null),
    });
    await db.update(clubMessageDeliveries).set({
      status: result.success ? "sent" : "failed",
      attemptCount: delivery.attemptCount + 1,
      sentAt: result.success ? new Date() : null,
      providerMessageId: result.messageId ?? null,
      lastError: result.success ? null : (result.error || "Email delivery failed"),
    }).where(eq(clubMessageDeliveries.id, delivery.id));
  }

  await db.update(clubMessages).set({
    status: "sent",
    sentAt: message.sentAt ?? new Date(),
  }).where(eq(clubMessages.id, messageId));

  await deliverPushForMessage(messageId);
}

async function toMessageView(message: ClubMessage, unread: boolean): Promise<MessageView> {
  const sender = await storage.getUser(message.senderUserId);
  const policy = message.policyId
    ? (await db.select().from(clubPolicies).where(eq(clubPolicies.id, message.policyId)).limit(1))[0]
    : undefined;
  const event = message.eventId
    ? (await db.select().from(events).where(eq(events.id, message.eventId)).limit(1))[0]
    : undefined;
  return {
    id: message.id,
    clubId: message.clubId,
    kind: message.kind,
    title: message.title,
    body: message.body,
    unread,
    senderName: sender ? displayName(sender) : "Club staff",
    senderRole: message.senderRole,
    audienceType: message.audienceType,
    policyId: message.policyId,
    policyTitle: policy?.title ?? null,
    linkUrl: message.linkUrl,
    linkLabel: message.linkLabel,
    eventId: message.eventId,
    event: event ? {
      id: event.id,
      type: event.type,
      startTime: event.startTime.toISOString(),
      location: event.location,
    } : null,
    scheduledAt: message.scheduledAt ? message.scheduledAt.toISOString() : null,
    sentAt: message.sentAt ? message.sentAt.toISOString() : null,
    createdAt: message.createdAt.toISOString(),
    status: message.status,
  };
}

export async function sendClubMessage(params: SendClubMessage & { actorUserId: string }) {
  const actor = await requireActor(params.actorUserId);
  const clubId = actorClubId(actor, params.clubId);
  await authorizeSend(actor, clubId, params);

  if (params.audienceType === "teams") await assertTeamsInClub(clubId, params.teamIds || []);
  if (params.policyId) {
    const [policy] = await db.select().from(clubPolicies).where(eq(clubPolicies.id, params.policyId)).limit(1);
    if (!policy || policy.clubId !== clubId) throw new MessagingError("Policy document not found", 404);
    if (!canAttachMessagePolicy(actorMessageRoles(actor, clubId))) {
      throw new MessagingError("You cannot attach policy documents", 403);
    }
  }

  let eventType: string | null = null;
  if (params.eventId) {
    const [event]: Event[] = await db.select().from(events).where(eq(events.id, params.eventId)).limit(1);
    if (!event) throw new MessagingError("Event not found", 404);
    const eventClubId = event.clubId || (event.teamId ? (await db.select().from(teams).where(eq(teams.id, event.teamId)).limit(1))[0]?.clubId : null);
    if (eventClubId !== clubId) throw new MessagingError("Event is outside this club", 403);
    if (event.teamId && !canMessageClubTeam(actor, clubId, event.teamId) && !isClubWideStaff(actor, clubId) && !isClubStaff(actor, clubId)) {
      throw new MessagingError("You cannot link this event", 403);
    }
    if (!event.teamId && !canSendClubMessageAudience(actorMessageRoles(actor, clubId), "club") && !isClubStaff(actor, clubId)) {
      throw new MessagingError("You cannot link this event", 403);
    }
    eventType = event.type;
  }

  const scheduledAt = params.scheduledAt ? new Date(params.scheduledAt) : null;
  const scheduleForLater = params.kind === "reminder" && scheduledAt !== null && scheduledAt.getTime() > Date.now();
  const recipients = scheduleForLater
    ? new Map<string, Set<string>>()
    : await resolveRecipients({ clubId, senderUserId: actor.id, input: params, eventType });

  if (!scheduleForLater && recipients.size === 0) {
    throw new MessagingError("No permitted recipients were found for this audience", 400);
  }

  const messageId = `msg_${randomUUID()}`;
  const linkUrl = params.linkUrl && params.linkUrl !== "" ? params.linkUrl : null;
  await db.insert(clubMessages).values({
    id: messageId,
    clubId,
    senderUserId: actor.id,
    senderRole: senderRoleFor(actor, clubId),
    kind: params.kind,
    title: params.title,
    body: params.body,
    audienceType: params.audienceType,
    audienceTeamIds: params.teamIds || [],
    audiencePlayerIds: params.playerIds || [],
    audiencePackageId: params.packageId || null,
    policyId: params.policyId || null,
    linkUrl,
    linkLabel: params.linkLabel || null,
    eventId: params.eventId || null,
    scheduledAt,
    status: scheduleForLater ? "scheduled" : "sending",
    sendEmail: defaultSendEmail(params.kind, params.sendEmail),
  });

  const summary = {
    audienceType: params.audienceType,
    teamCount: params.teamIds?.length || 0,
    playerCount: params.playerIds?.length || 0,
    packageId: params.packageId || null,
    recipientCount: recipients.size,
    kind: params.kind,
  };
  await writeAudit(messageId, actor.id, "created", summary);

  if (scheduleForLater) {
    await writeAudit(messageId, actor.id, "scheduled", { ...summary, scheduledAt: scheduledAt?.toISOString() || null });
  } else {
    await persistRecipients(messageId, recipients, defaultSendEmail(params.kind, params.sendEmail));
    await deliverMessage(messageId);
    await writeAudit(messageId, actor.id, "sent", summary);
  }

  const [saved]: ClubMessage[] = await db.select().from(clubMessages).where(eq(clubMessages.id, messageId)).limit(1);
  return {
    id: messageId,
    status: saved?.status ?? (scheduleForLater ? "scheduled" : "sent"),
    recipientCount: recipients.size,
  };
}

export async function processDueClubMessages() {
  const due: ClubMessage[] = await db.select().from(clubMessages).where(and(
    eq(clubMessages.status, "scheduled"),
    lte(clubMessages.scheduledAt, new Date()),
  ));
  for (const message of due) {
    await deliverMessage(message.id);
    await writeAudit(message.id, message.senderUserId, "sent", {
      audienceType: message.audienceType,
      scheduled: true,
    });
  }
  return { processed: due.length };
}

export async function retryFailedClubMessageDeliveries(messageId: string) {
  await deliverMessage(messageId);
}

export async function listInboxMessages(actorUserId: string): Promise<InboxMessageSummary[]> {
  await requireActor(actorUserId);
  await processDueClubMessages();
  const recipientRows: ClubMessageRecipient[] = await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.userId, actorUserId));
  if (recipientRows.length === 0) return [];
  const messageIds = recipientRows.map((row) => row.messageId);
  const messages: ClubMessage[] = await db.select().from(clubMessages).where(inArray(clubMessages.id, messageIds));
  const byId = new Map(messages.map((message) => [message.id, message]));
  const summaries: InboxMessageSummary[] = [];
  for (const recipient of recipientRows) {
    const message = byId.get(recipient.messageId);
    if (!message || message.status !== "sent") continue;
    const stillAllowed = await recipientStillAllowed(actorUserId, message, recipient.playerIds);
    if (!stillAllowed) continue;
    const sender = await storage.getUser(message.senderUserId);
    summaries.push({
      id: message.id,
      kind: message.kind,
      title: message.title,
      unread: recipient.inboxStatus === "unread",
      senderName: sender ? displayName(sender) : "Club staff",
      sentAt: message.sentAt ? message.sentAt.toISOString() : null,
      createdAt: message.createdAt.toISOString(),
      audienceType: message.audienceType,
      teamIds: message.audienceTeamIds || [],
      body: message.body,
    });
  }
  return summaries.sort((a, b) => (b.sentAt || b.createdAt).localeCompare(a.sentAt || a.createdAt));
}

async function visibleFeedTeamIds(actor: User, clubId: string): Promise<string[]> {
  const clubTeams: Team[] = await db.select().from(teams).where(eq(teams.clubId, clubId));
  const clubTeamIds = clubTeams.map((team) => team.id);
  if (isClubWideStaff(actor, clubId) || isClubStaff(actor, clubId)) return clubTeamIds;

  const visible = new Set<string>();
  for (const teamId of actor.teamIds || []) {
    if (clubTeamIds.includes(teamId) && isAssignedCoach(actor, teamId)) visible.add(teamId);
  }
  const parentPlayers: Player[] = await db.select().from(players).where(eq(players.parentId, actor.id));
  for (const player of parentPlayers) {
    if (clubTeamIds.includes(player.teamId)) visible.add(player.teamId);
  }
  const guardianRows: PlayerGuardian[] = await db.select().from(playerGuardians).where(eq(playerGuardians.userId, actor.id));
  if (guardianRows.length > 0) {
    const guardianPlayers: Player[] = await db.select().from(players).where(inArray(players.id, guardianRows.map((row) => row.playerId)));
    for (const player of guardianPlayers) {
      if (clubTeamIds.includes(player.teamId)) visible.add(player.teamId);
    }
  }
  return [...visible];
}

function actorBelongsToClub(actor: User, clubId: string): boolean {
  return actor.clubId === clubId
    || actor.activeClubId === clubId
    || actor.clubMemberships?.some((membership) => membership.clubId === clubId) === true;
}

export async function listMessageFeed(
  actorUserId: string,
  query: { scope?: "all" | "club" | "team"; teamId?: string } = {},
): Promise<FeedMessage[]> {
  const actor = await requireActor(actorUserId);
  await processDueClubMessages();
  const clubId = actor.activeClubId || actor.clubId;
  if (!clubId || !actorBelongsToClub(actor, clubId)) return [];

  const scope = query.scope || "all";
  const visibleTeams = await visibleFeedTeamIds(actor, clubId);
  if (scope === "team") {
    if (!query.teamId) throw new MessagingError("Select a team", 400);
    if (!visibleTeams.includes(query.teamId)) throw new MessagingError("You cannot view that team feed", 403);
  }

  const messages: ClubMessage[] = await db.select().from(clubMessages).where(eq(clubMessages.clubId, clubId));
  const recipientRows: ClubMessageRecipient[] = await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.userId, actorUserId));
  const unreadByMessage = new Map(recipientRows.map((row) => [row.messageId, row.inboxStatus === "unread"]));

  const feed: FeedMessage[] = [];
  for (const message of messages) {
    if (message.status !== "sent") continue;
    if (message.audienceType !== "club" && message.audienceType !== "teams") continue;

    const teamIds = message.audienceTeamIds || [];
    const canSeeClub = message.audienceType === "club";
    const canSeeTeam = message.audienceType === "teams" && teamIds.some((teamId) => visibleTeams.includes(teamId));
    const isSender = message.senderUserId === actorUserId;
    if (!canSeeClub && !canSeeTeam && !isSender) continue;

    if (scope === "club" && message.audienceType !== "club") continue;
    if (scope === "team" && (message.audienceType !== "teams" || !teamIds.includes(query.teamId!))) continue;

    const sender = await storage.getUser(message.senderUserId);
    feed.push({
      id: message.id,
      kind: message.kind,
      title: message.title,
      unread: unreadByMessage.get(message.id) === true,
      senderName: sender ? displayName(sender) : "Club staff",
      sentAt: message.sentAt ? message.sentAt.toISOString() : null,
      createdAt: message.createdAt.toISOString(),
      audienceType: message.audienceType,
      teamIds,
      body: message.body,
    });
  }

  return feed.sort((a, b) => (b.sentAt || b.createdAt).localeCompare(a.sentAt || a.createdAt));
}

async function recipientStillAllowed(actorUserId: string, message: ClubMessage, playerIds: string[]): Promise<boolean> {
  const actor = await loadActor(actorUserId);
  if (!actor) return false;
  if (playerIds.length === 0) {
    const roles = membershipRolesForClub(actor, message.clubId);
    if (isClubStaff(actor, message.clubId) || isClubWideStaff(actor, message.clubId) || roles.includes("finance") || roles.includes("coach")) {
      return actor.clubId === message.clubId || actor.activeClubId === message.clubId
        || actor.clubMemberships?.some((membership) => membership.clubId === message.clubId) === true
        || (actor.teamIds || []).length > 0;
    }
    return false;
  }
  for (const playerId of playerIds) {
    if (await storage.isPlayerGuardian(playerId, actorUserId)) return true;
  }
  return false;
}

export async function getInboxMessage(actorUserId: string, messageId: string): Promise<MessageView> {
  await requireActor(actorUserId);
  await processDueClubMessages();
  const [message]: ClubMessage[] = await db.select().from(clubMessages).where(eq(clubMessages.id, messageId)).limit(1);
  if (!message) throw new MessagingError("Message not found", 404);

  const [recipient]: ClubMessageRecipient[] = await db.select().from(clubMessageRecipients).where(and(
    eq(clubMessageRecipients.messageId, messageId),
    eq(clubMessageRecipients.userId, actorUserId),
  )).limit(1);

  if (recipient && message.status === "sent") {
    const allowed = await recipientStillAllowed(actorUserId, message, recipient.playerIds);
    if (!allowed) throw new MessagingError("Message not found", 404);
    return toMessageView(message, recipient.inboxStatus === "unread");
  }

  if (message.senderUserId === actorUserId) {
    return toMessageView(message, false);
  }

  throw new MessagingError("Message not found", 404);
}

export async function markInboxMessageRead(actorUserId: string, messageId: string) {
  const view = await getInboxMessage(actorUserId, messageId);
  const [recipient]: ClubMessageRecipient[] = await db.select().from(clubMessageRecipients).where(and(
    eq(clubMessageRecipients.messageId, messageId),
    eq(clubMessageRecipients.userId, actorUserId),
  )).limit(1);
  if (!recipient) throw new MessagingError("Message not found", 404);

  const now = new Date();
  await db.update(clubMessageRecipients).set({
    inboxStatus: "read",
    readAt: recipient.readAt ?? now,
  }).where(eq(clubMessageRecipients.id, recipient.id));
  await db.update(clubMessageDeliveries).set({
    status: "read",
    readAt: now,
  }).where(and(
    eq(clubMessageDeliveries.messageId, messageId),
    eq(clubMessageDeliveries.recipientUserId, actorUserId),
    eq(clubMessageDeliveries.channel, "inbox"),
  ));
  return { ...view, unread: false };
}

export async function listSentMessages(actorUserId: string): Promise<SentMessageSummary[]> {
  const actor = await requireActor(actorUserId);
  const clubId = actor.activeClubId || actor.clubId;
  if (!clubId) return [];
  const canSend = canSendAnyClubMessage(membershipRolesForClub(actor, clubId));
  if (!canSend) return [];

  const messages: ClubMessage[] = await db.select().from(clubMessages)
    .where(eq(clubMessages.senderUserId, actorUserId))
    .orderBy(desc(clubMessages.createdAt));

  const summaries: SentMessageSummary[] = [];
  for (const message of messages) {
    const recipients: ClubMessageRecipient[] = await db.select().from(clubMessageRecipients).where(eq(clubMessageRecipients.messageId, message.id));
    const deliveries: ClubMessageDelivery[] = await db.select().from(clubMessageDeliveries).where(eq(clubMessageDeliveries.messageId, message.id));
    const view = await toMessageView(message, false);
    summaries.push({
      ...view,
      recipientCount: recipients.length,
      unreadCount: recipients.filter((row) => row.inboxStatus === "unread").length,
      delivery: {
        queued: deliveries.filter((row) => row.status === "queued").length,
        sent: deliveries.filter((row) => row.status === "sent").length,
        failed: deliveries.filter((row) => row.status === "failed").length,
        read: deliveries.filter((row) => row.status === "read").length,
      },
    });
  }
  return summaries;
}

export async function getUnreadMessageCount(actorUserId: string): Promise<number> {
  const inbox = await listInboxMessages(actorUserId);
  return inbox.filter((item) => item.unread).length;
}

export async function getComposeOptions(actorUserId: string, requestedClubId?: string) {
  const actor = await requireActor(actorUserId);
  const clubId = actorClubId(actor, requestedClubId);
  const roles = membershipRolesForClub(actor, clubId);
  if (!canSendAnyClubMessage(roles)) throw new MessagingError("You cannot send club messages", 403);

  const clubWide = isClubWideStaff(actor, clubId) || isClubStaff(actor, clubId);
  const clubTeams: Team[] = await db.select().from(teams).where(eq(teams.clubId, clubId));
  const visibleTeams = clubWide
    ? clubTeams
    : clubTeams.filter((team) => isAssignedCoach(actor, team.id));
  const teamIds = visibleTeams.map((team) => team.id);
  const canTargetChildren = canSendClubMessageAudience(roles, "children");
  const teamPlayers: Array<{ id: string; name: string; teamId: string }> = canTargetChildren && teamIds.length
    ? await db.select({ id: players.id, name: players.name, teamId: players.teamId }).from(players).where(inArray(players.teamId, teamIds))
    : [];

  const packages: MembershipPackage[] = canSendClubMessageAudience(roles, "package")
    ? await db.select().from(membershipPackages).where(eq(membershipPackages.clubId, clubId))
    : [];
  const packageIds = packages.map((pkg) => pkg.id);
  const versions: MembershipPackageVersion[] = packageIds.length
    ? await db.select().from(membershipPackageVersions).where(inArray(membershipPackageVersions.packageId, packageIds))
    : [];

  const policies = canAttachMessagePolicy(roles)
    ? await db.select({ id: clubPolicies.id, title: clubPolicies.title }).from(clubPolicies).where(eq(clubPolicies.clubId, clubId))
    : [];

  const upcoming: Event[] = await db.select().from(events);
  const visibleEvents = upcoming
    .filter((event) => {
      if (event.clubId === clubId && !event.teamId) return clubWide || canSendClubMessageAudience(roles, "club");
      if (event.teamId && teamIds.includes(event.teamId)) return true;
      return false;
    })
    .filter((event) => event.startTime.getTime() >= Date.now() - 24 * 60 * 60 * 1000)
    .slice(0, 50)
    .map((event) => ({
      id: event.id,
      type: event.type,
      teamId: event.teamId,
      startTime: event.startTime.toISOString(),
      location: event.location,
      name: event.name,
      opponent: event.opponent,
    }));

  return {
    clubId,
    canSendClubWide: canSendClubMessageAudience(roles, "club"),
    canTargetChildren,
    canTargetPackage: canSendClubMessageAudience(roles, "package"),
    canAttachPolicy: canAttachMessagePolicy(roles),
    teams: visibleTeams.map((team) => ({ id: team.id, name: team.name })),
    players: canTargetChildren ? teamPlayers : [],
    packages: packages.map((pkg) => ({
      id: pkg.id,
      title: versions.find((version) => version.packageId === pkg.id && version.version === pkg.currentVersion)?.title || "Package",
      status: pkg.status,
    })),
    policies,
    events: visibleEvents,
  };
}

let intervalHandle: NodeJS.Timeout | null = null;

export function startMessagingDeliveryService(intervalMs = 60 * 1000): void {
  if (intervalHandle) return;
  processDueClubMessages().catch((error) => console.error("[messaging] Initial sweep failed:", error));
  intervalHandle = setInterval(() => {
    processDueClubMessages().catch((error) => console.error("[messaging] Sweep failed:", error));
  }, intervalMs);
  console.log(`[messaging] Started (interval: ${intervalMs}ms)`);
}
