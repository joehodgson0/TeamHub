import { storage } from "../storage";
import { db } from "../db";
import { playerRegistrations } from "@shared/schema";
import { eq, inArray } from "drizzle-orm";
import {
  canViewerAccessEvent,
  filterEventsForViewer,
  type MembershipVisibility,
} from "@shared/trialist-event-access";
import { isClubStaff, isClubWideStaff, loadActor } from "./clubAccess";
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

function betterMembership(current: MembershipVisibility, next: MembershipVisibility): MembershipVisibility {
  if (current === "full_member" || next === "full_member") return "full_member";
  if (current === "trialist" || next === "trialist") return "trialist";
  if (current === "expired_trialist" || next === "expired_trialist") return "expired_trialist";
  return next ?? current;
}

export async function buildViewer(userId: string) {
  const user = await loadActor(userId);
  const parentPlayers = user?.roles?.includes("parent") ? await storage.getPlayersByParentId(userId) : [];
  const registrations = await registrationsByPlayerIds(parentPlayers.map((player) => player.id));
  const membershipByTeam = new Map<string, MembershipVisibility>();
  const membershipByClub = new Map<string, MembershipVisibility>();
  const parentClubIds = new Set<string>();
  const coachedClubIds = new Set<string>();

  for (const player of parentPlayers) {
    const registration = registrations.find((entry: typeof playerRegistrations.$inferSelect) => entry.playerId === player.id);
    const membership = membershipFromRegistration(registration);
    membershipByTeam.set(player.teamId, betterMembership(membershipByTeam.get(player.teamId) ?? null, membership));
    const team = await storage.getTeam(player.teamId);
    if (team?.clubId) {
      parentClubIds.add(team.clubId);
      membershipByClub.set(team.clubId, betterMembership(membershipByClub.get(team.clubId) ?? null, membership));
    }
  }

  const coachedTeamIds = user?.roles?.includes("coach") ? (user.teamIds || []) : [];
  for (const teamId of coachedTeamIds) {
    const team = await storage.getTeam(teamId);
    if (team?.clubId) coachedClubIds.add(team.clubId);
  }

  const staffClubIds = new Set<string>([
    ...coachedClubIds,
    ...(user?.clubMemberships || [])
      .filter((membership) => membership.roles.includes("clubManager") || membership.roles.includes("coach") || membership.roles.includes("headCoach") || membership.roles.includes("secretary") || membership.roles.includes("welfareOfficer") || membership.roles.includes("director"))
      .map((membership) => membership.clubId),
  ]);
  if (user && (isClubStaff(user, user.activeClubId || user.clubId || "") || isClubWideStaff(user, user.activeClubId || user.clubId || ""))) {
    staffClubIds.add(user.activeClubId || user.clubId || "");
  }

  return {
    user,
    isStaffForTeam: (teamId: string) => {
      if (!user) return false;
      if (user.roles?.includes("coach") && user.teamIds?.includes(teamId)) return true;
      return false;
    },
    membershipForTeam: (teamId: string) => membershipByTeam.get(teamId) ?? null,
    isStaffForClub: (clubId: string) => {
      if (!user) return false;
      if (isClubStaff(user, clubId)) return true;
      return staffClubIds.has(clubId);
    },
    membershipForClub: (clubId: string) => membershipByClub.get(clubId) ?? null,
    parentPlayers,
    parentClubIds,
    staffClubIds,
  };
}

async function staffAccessForEvent(userId: string, event: { teamId?: string | null; clubId?: string | null }) {
  const user = await loadActor(userId);
  if (!user) return false;
  if (event.teamId) {
    const team = await storage.getTeam(event.teamId);
    if (!team) return false;
    return isClubStaff(user, team.clubId) || isClubWideStaff(user, team.clubId);
  }
  if (event.clubId) return isClubStaff(user, event.clubId) || isClubWideStaff(user, event.clubId);
  return false;
}

async function clubIdsForUser(userId: string) {
  const viewer = await buildViewer(userId);
  const clubIds = new Set<string>([
    ...viewer.parentClubIds,
    ...viewer.staffClubIds,
  ]);
  if (viewer.user?.activeClubId) clubIds.add(viewer.user.activeClubId);
  if (viewer.user?.clubId) clubIds.add(viewer.user.clubId);
  for (const membership of viewer.user?.clubMemberships || []) {
    clubIds.add(membership.clubId);
  }
  return { viewer, clubIds };
}

export async function listVisibleEventsForUser(userId: string): Promise<Event[]> {
  const { viewer, clubIds } = await clubIdsForUser(userId);
  const teamIds = new Set<string>([
    ...(viewer.user?.teamIds || []),
    ...viewer.parentPlayers.map((player) => player.teamId),
  ]);
  if (viewer.user && (isClubStaff(viewer.user, viewer.user.activeClubId || viewer.user.clubId || "") || isClubWideStaff(viewer.user, viewer.user.activeClubId || viewer.user.clubId || ""))) {
    const clubTeams = await storage.getTeamsByClubId(viewer.user.activeClubId || viewer.user.clubId || "");
    for (const team of clubTeams) teamIds.add(team.id);
  }
  const events: Event[] = [];
  for (const teamId of teamIds) {
    events.push(...await storage.getEventsByTeamId(teamId));
  }
  for (const clubId of clubIds) {
    const clubEvents = await storage.getEventsByClubId(clubId);
    events.push(...clubEvents.filter((event) => !event.teamId));
  }
  const unique = events.filter((event, index, self) => index === self.findIndex((entry) => entry.id === event.id));
  const visible: Event[] = [];
  for (const event of unique) {
    if (await staffAccessForEvent(userId, event) || canViewerAccessEvent(viewer, event)) {
      visible.push(event);
    }
  }
  return visible;
}

export async function getVisibleEventForUser(userId: string, eventId: string): Promise<Event | null> {
  const event = await storage.getEvent(eventId);
  if (!event) return null;
  if (await staffAccessForEvent(userId, event)) return event;
  const viewer = await buildViewer(userId);
  return canViewerAccessEvent(viewer, event) ? event : null;
}

export async function filterEventsForUser<T extends { type: string; teamId?: string | null; clubId?: string | null }>(userId: string, events: T[]): Promise<T[]> {
  const viewer = await buildViewer(userId);
  const visible: T[] = [];
  for (const event of events) {
    if (await staffAccessForEvent(userId, event) || canViewerAccessEvent(viewer, event)) {
      visible.push(event);
    }
  }
  return visible;
}

export async function filterMatchResultsForUser<T extends { teamId: string }>(userId: string, results: T[]): Promise<T[]> {
  const visible: T[] = [];
  for (const result of results) {
    const fakeEvent = { type: "match", teamId: result.teamId };
    if (await staffAccessForEvent(userId, fakeEvent)) {
      visible.push(result);
      continue;
    }
    const viewer = await buildViewer(userId);
    if (canViewerAccessEvent(viewer, fakeEvent)) visible.push(result);
  }
  return visible;
}

export { filterEventsForViewer };
