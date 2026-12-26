import { storage } from "../storage";
import { db } from "../db";
import { playerRegistrations } from "@shared/schema";
import { eq, inArray } from "drizzle-orm";
import {
  canViewerAccessEvent,
  filterEventsForViewer,
  type MembershipVisibility,
} from "@shared/trialist-event-access";
import { isClubStaff, loadActor } from "./clubAccess";
import type { Event } from "@shared/schema";

async function registrationsByPlayerIds(playerIds: string[]) {
  if (playerIds.length === 0) return [];
  return db.select().from(playerRegistrations).where(inArray(playerRegistrations.playerId, playerIds));
}

function membershipFromRegistration(registration: typeof playerRegistrations.$inferSelect | undefined): MembershipVisibility {
  if (!registration) return "full_member";
  if (registration.membershipStatus === "full_member") return "full_member";
  if (registration.trialExpiresAt && registration.trialExpiresAt.getTime() <= Date.now()) return "expired_trialist";
  return "trialist";
}

export async function buildViewer(userId: string) {
  const user = await loadActor(userId);
  const parentPlayers = user?.roles?.includes("parent") ? await storage.getPlayersByParentId(userId) : [];
  const registrations = await registrationsByPlayerIds(parentPlayers.map((player) => player.id));
  const membershipByTeam = new Map<string, MembershipVisibility>();

  for (const player of parentPlayers) {
    const registration = registrations.find((entry: typeof playerRegistrations.$inferSelect) => entry.playerId === player.id);
    const membership = membershipFromRegistration(registration);
    const current = membershipByTeam.get(player.teamId);
    if (current === "full_member") continue;
    if (membership === "full_member" || !current) {
      membershipByTeam.set(player.teamId, membership);
    } else if (current === "expired_trialist" && membership === "trialist") {
      membershipByTeam.set(player.teamId, membership);
    }
  }

  return {
    user,
    isStaffForTeam: (teamId: string) => {
      if (!user) return false;
      if (user.roles?.includes("coach") && user.teamIds?.includes(teamId)) return true;
      return false;
    },
    membershipForTeam: (teamId: string) => membershipByTeam.get(teamId) ?? null,
    parentPlayers,
  };
}

async function staffClubAccess(userId: string, teamId: string) {
  const user = await loadActor(userId);
  const team = await storage.getTeam(teamId);
  if (!user || !team) return false;
  return isClubStaff(user, team.clubId);
}

export async function listVisibleEventsForUser(userId: string): Promise<Event[]> {
  const viewer = await buildViewer(userId);
  const teamIds = new Set<string>([
    ...(viewer.user?.teamIds || []),
    ...viewer.parentPlayers.map((player) => player.teamId),
  ]);
  if (viewer.user && isClubStaff(viewer.user, viewer.user.activeClubId || viewer.user.clubId || "")) {
    const clubTeams = await storage.getTeamsByClubId(viewer.user.activeClubId || viewer.user.clubId || "");
    for (const team of clubTeams) teamIds.add(team.id);
  }
  const events: Event[] = [];
  for (const teamId of teamIds) {
    events.push(...await storage.getEventsByTeamId(teamId));
  }
  const unique = events.filter((event, index, self) => index === self.findIndex((entry) => entry.id === event.id));
  const visible: Event[] = [];
  for (const event of unique) {
    if (await staffClubAccess(userId, event.teamId) || canViewerAccessEvent(viewer, event)) {
      visible.push(event);
    }
  }
  return visible;
}

export async function getVisibleEventForUser(userId: string, eventId: string): Promise<Event | null> {
  const event = await storage.getEvent(eventId);
  if (!event) return null;
  if (await staffClubAccess(userId, event.teamId)) return event;
  const viewer = await buildViewer(userId);
  return canViewerAccessEvent(viewer, event) ? event : null;
}

export async function filterEventsForUser<T extends { type: string; teamId: string }>(userId: string, events: T[]): Promise<T[]> {
  const viewer = await buildViewer(userId);
  const visible: T[] = [];
  for (const event of events) {
    if (await staffClubAccess(userId, event.teamId) || canViewerAccessEvent(viewer, event)) {
      visible.push(event);
    }
  }
  return visible;
}

export async function filterMatchResultsForUser<T extends { teamId: string }>(userId: string, results: T[]): Promise<T[]> {
  const visible: T[] = [];
  for (const result of results) {
    const fakeEvent = { type: "match", teamId: result.teamId };
    if (await staffClubAccess(userId, result.teamId)) {
      visible.push(result);
      continue;
    }
    const viewer = await buildViewer(userId);
    if (canViewerAccessEvent(viewer, fakeEvent)) visible.push(result);
  }
  return visible;
}

export { filterEventsForViewer };
