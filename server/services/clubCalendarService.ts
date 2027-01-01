import { randomUUID } from "node:crypto";
import { z } from "zod";
import { storage } from "../storage";
import { actorHasClubPermission, canManageClub, isClubStaff, loadActor } from "./clubAccess";
import { listVisibleEventsForUser } from "./eventVisibilityService";
import type { Event } from "@shared/schema";

export class ClubCalendarError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "ClubCalendarError";
  }
}

export const clubWideEventRequestSchema = z.object({
  type: z.enum(["match", "tournament", "training", "social"]),
  friendly: z.boolean().optional().default(false),
  name: z.string().trim().optional(),
  opponent: z.string().trim().optional(),
  location: z.string().trim().min(1, "Location is required"),
  startTime: z.coerce.date(),
  endTime: z.coerce.date(),
  meetBeforeMinutes: z.union([
    z.literal(0),
    z.literal(15),
    z.literal(30),
    z.literal(45),
    z.literal(60),
  ]).optional().default(0),
  additionalInfo: z.string().trim().optional(),
  homeAway: z.enum(["home", "away"]).optional(),
}).refine(({ startTime, endTime }) => endTime > startTime, {
  message: "End time must be after start time",
  path: ["endTime"],
});

export const clubWideEventUpdateSchema = z.object({
  type: z.enum(["match", "tournament", "training", "social"]).optional(),
  friendly: z.boolean().optional(),
  name: z.string().trim().optional(),
  opponent: z.string().trim().optional(),
  location: z.string().trim().min(1).optional(),
  startTime: z.coerce.date().optional(),
  endTime: z.coerce.date().optional(),
  meetBeforeMinutes: z.union([
    z.literal(0),
    z.literal(15),
    z.literal(30),
    z.literal(45),
    z.literal(60),
  ]).optional(),
  additionalInfo: z.string().trim().optional(),
  homeAway: z.enum(["home", "away"]).optional(),
});

async function userBelongsToClub(userId: string, clubId: string): Promise<boolean> {
  const user = await loadActor(userId);
  if (!user) return false;
  if (isClubStaff(user, clubId)) return true;
  if (user.clubMemberships?.some((membership) => membership.clubId === clubId)) return true;
  if ((user.activeClubId || user.clubId) === clubId) return true;
  if (user.roles?.includes("coach") && user.teamIds?.length) {
    for (const teamId of user.teamIds) {
      const team = await storage.getTeam(teamId);
      if (team?.clubId === clubId) return true;
    }
  }
  if (user.roles?.includes("parent")) {
    const players = await storage.getPlayersByParentId(userId);
    for (const player of players) {
      const team = await storage.getTeam(player.teamId);
      if (team?.clubId === clubId) return true;
    }
  }
  return false;
}

async function requireClubManager(actorUserId: string, clubId: string) {
  const actor = await loadActor(actorUserId);
  if (!(await canManageClub(actorUserId, clubId)) && !actorHasClubPermission(actor, clubId, "events.manageClub")) {
    throw new ClubCalendarError("Only club managers can manage club-wide events", 403);
  }
}

function isClubWide(event: Event) {
  return !event.teamId && Boolean(event.clubId);
}

export async function createClubWideEvent(input: {
  actorUserId: string;
  clubId: string;
  type: string;
  name?: string;
  opponent?: string;
  location: string;
  startTime: Date | string;
  endTime: Date | string;
  friendly?: boolean;
  meetBeforeMinutes?: 0 | 15 | 30 | 45 | 60;
  additionalInfo?: string;
  homeAway?: "home" | "away";
}): Promise<Event> {
  const parsed = clubWideEventRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new ClubCalendarError(parsed.error.issues[0]?.message || "Invalid event details", 400);
  }
  await requireClubManager(input.actorUserId, input.clubId);

  const club = await storage.getClub(input.clubId);
  if (!club) throw new ClubCalendarError("Club not found", 404);

  return storage.createEvent({
    id: `event_${randomUUID()}`,
    type: parsed.data.type,
    friendly: parsed.data.friendly,
    name: parsed.data.name,
    opponent: parsed.data.opponent,
    location: parsed.data.location,
    startTime: parsed.data.startTime,
    endTime: parsed.data.endTime,
    meetBeforeMinutes: parsed.data.meetBeforeMinutes,
    additionalInfo: parsed.data.additionalInfo,
    homeAway: parsed.data.homeAway,
    teamId: null,
    clubId: input.clubId,
    availability: {},
    attendance: {},
  });
}

export async function updateClubWideEvent(input: {
  actorUserId: string;
  eventId: string;
  updates: Record<string, unknown>;
}): Promise<Event> {
  const event = await storage.getEvent(input.eventId);
  if (!event || !isClubWide(event) || !event.clubId) {
    throw new ClubCalendarError("Event not found", 404);
  }
  await requireClubManager(input.actorUserId, event.clubId);

  const parsed = clubWideEventUpdateSchema.safeParse(input.updates);
  if (!parsed.success) {
    throw new ClubCalendarError(parsed.error.issues[0]?.message || "Invalid event details", 400);
  }
  const nextStart = parsed.data.startTime ?? event.startTime;
  const nextEnd = parsed.data.endTime ?? event.endTime;
  if (nextEnd <= nextStart) {
    throw new ClubCalendarError("End time must be after start time", 400);
  }

  const updated = await storage.updateEvent(event.id, {
    ...parsed.data,
    teamId: null,
    clubId: event.clubId,
  });
  if (!updated) throw new ClubCalendarError("Event not found", 404);
  return updated;
}

export async function deleteClubWideEvent(input: {
  actorUserId: string;
  eventId: string;
}): Promise<void> {
  const event = await storage.getEvent(input.eventId);
  if (!event || !isClubWide(event) || !event.clubId) {
    throw new ClubCalendarError("Event not found", 404);
  }
  await requireClubManager(input.actorUserId, event.clubId);
  await storage.deleteEvent(event.id);
}

export async function listClubCalendarForUser(userId: string, clubId: string): Promise<Event[]> {
  if (!(await userBelongsToClub(userId, clubId))) {
    throw new ClubCalendarError("You do not have access to this club calendar", 403);
  }
  const visible = await listVisibleEventsForUser(userId);
  const clubTeams = await storage.getTeamsByClubId(clubId);
  const teamIds = new Set(clubTeams.map((team) => team.id));
  return visible
    .filter((event) => event.clubId === clubId || (event.teamId != null && teamIds.has(event.teamId)))
    .sort((left, right) => new Date(left.startTime).getTime() - new Date(right.startTime).getTime());
}
