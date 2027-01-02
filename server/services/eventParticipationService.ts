import { eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { playerRegistrations, type Player } from "@shared/schema";
import { getEventParticipationPhase } from "@shared/event-participation";
import { isUnplayedMatchOutcome } from "@shared/event-outcome";
import { isMatchEvent } from "@shared/trialist-event-access";
import { isAssignedCoach, loadActor } from "./clubAccess";
import { getVisibleEventForUser } from "./eventVisibilityService";

export class EventParticipationError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function playersWithMembershipStatus(players: Player[]) {
  if (players.length === 0) return [];
  const registrations: Array<typeof playerRegistrations.$inferSelect> = await db.select().from(playerRegistrations).where(
    inArray(playerRegistrations.playerId, players.map((player) => player.id)),
  );
  return players.map((player) => {
    const registration = registrations.find((entry) => entry.playerId === player.id);
    let membershipStatus: "trialist" | "full_member" | "expired_trialist" = "full_member";
    if (registration) {
      if (registration.membershipStatus === "full_member") membershipStatus = "full_member";
      else if (registration.trialExpiresAt && registration.trialExpiresAt.getTime() <= Date.now()) membershipStatus = "expired_trialist";
      else membershipStatus = "trialist";
    }
    return { ...player, membershipStatus };
  });
}

async function membershipForPlayer(playerId: string): Promise<"trialist" | "full_member" | "expired_trialist"> {
  const [registration] = await db.select().from(playerRegistrations).where(eq(playerRegistrations.playerId, playerId)).limit(1);
  if (!registration) return "full_member";
  if (registration.membershipStatus === "full_member") return "full_member";
  if (registration.trialExpiresAt && registration.trialExpiresAt.getTime() <= Date.now()) return "expired_trialist";
  return "trialist";
}

export async function updateEventAvailability(input: {
  actorUserId: string;
  eventId: string;
  playerId: string;
  availability: "available" | "unavailable" | "pending";
}): Promise<void> {
  const actor = await loadActor(input.actorUserId);
  if (!actor) throw new EventParticipationError("Unauthorized", 401);

  const event = await storage.getEvent(input.eventId);
  if (!event) throw new EventParticipationError("Event not found", 404);
  if (!event.teamId) throw new EventParticipationError("Club-wide events do not use team availability", 400);
  if (isUnplayedMatchOutcome(event.result)) {
    throw new EventParticipationError("Availability cannot be changed for a cancelled or forfeited match", 409);
  }

  const player = await storage.getPlayer(input.playerId);
  if (!player || player.teamId !== event.teamId) {
    throw new EventParticipationError("You cannot update this player", 403);
  }

  const isTeamCoach = isAssignedCoach(actor, event.teamId);
  const isPlayerParent = Boolean(actor.roles?.includes("parent") && await storage.isPlayerGuardian(player.id, actor.id));
  if (!isTeamCoach && !isPlayerParent) {
    throw new EventParticipationError("You cannot update this player's availability", 403);
  }

  if (!isTeamCoach) {
    const visible = await getVisibleEventForUser(actor.id, event.id);
    if (!visible) throw new EventParticipationError("You cannot update this player's availability", 403);
    const membership = await membershipForPlayer(player.id);
    if (membership !== "full_member" && isMatchEvent(event.type)) {
      throw new EventParticipationError("You cannot update this player's availability", 403);
    }
  }

  if (new Date() >= new Date(event.startTime)) {
    throw new EventParticipationError("Availability can only be changed before the event starts", 400);
  }

  await storage.updateEvent(input.eventId, {
    availability: {
      ...event.availability,
      [input.playerId]: input.availability,
    },
  });
}

export async function updateEventAttendance(input: {
  actorUserId: string;
  eventId: string;
  playerId: string;
  attendance: "attended" | "absent";
}): Promise<void> {
  const actor = await loadActor(input.actorUserId);
  if (!actor) throw new EventParticipationError("Unauthorized", 401);

  const event = await storage.getEvent(input.eventId);
  if (!event) throw new EventParticipationError("Event not found", 404);
  if (!event.teamId) throw new EventParticipationError("Club-wide events do not use team attendance", 400);
  if (isUnplayedMatchOutcome(event.result)) {
    throw new EventParticipationError("Attendance cannot be recorded for a cancelled or forfeited match", 409);
  }

  const player = await storage.getPlayer(input.playerId);
  if (!player || player.teamId !== event.teamId) {
    throw new EventParticipationError("You cannot update this player", 403);
  }
  if (!isAssignedCoach(actor, event.teamId)) {
    throw new EventParticipationError("Only this team's coaches can verify attendance", 403);
  }
  if (getEventParticipationPhase(event.startTime, event.endTime) !== "completed") {
    throw new EventParticipationError("Attendance can only be recorded after the event ends", 400);
  }

  await storage.updateEvent(input.eventId, {
    attendance: {
      ...(event.attendance || {}),
      [input.playerId]: input.attendance,
    },
  });
}
