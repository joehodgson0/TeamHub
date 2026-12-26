import { storage } from "../storage";
import type { User } from "@shared/schema";

export async function loadActor(userId: string): Promise<User | undefined> {
  return storage.getUser(userId);
}

export function isClubStaff(user: User | undefined, clubId: string): boolean {
  if (!user) return false;
  if (user.roles?.includes("admin") && (user.clubId === clubId || user.activeClubId === clubId)) return true;
  return user.clubMemberships?.some(
    (membership) => membership.clubId === clubId && membership.roles.includes("clubManager"),
  ) === true || (user.roles?.includes("clubManager") === true && (user.clubId === clubId || user.activeClubId === clubId));
}

export function isAssignedCoach(user: User | undefined, teamId: string): boolean {
  return Boolean(user?.roles?.includes("coach") && user.teamIds?.includes(teamId));
}

export async function canManageClub(userId: string, clubId: string): Promise<boolean> {
  return isClubStaff(await loadActor(userId), clubId);
}

export function isClubFinance(user: User | undefined, clubId: string): boolean {
  if (!user?.roles?.includes("finance")) return false;
  return user.clubId === clubId || user.activeClubId === clubId
    || user.clubMemberships?.some((membership) => membership.clubId === clubId) === true;
}

export async function canViewClubFinance(userId: string, clubId: string): Promise<boolean> {
  const user = await loadActor(userId);
  return isClubStaff(user, clubId) || isClubFinance(user, clubId);
}

export async function canPromoteTeam(userId: string, teamId: string, clubId: string): Promise<boolean> {
  const user = await loadActor(userId);
  return isAssignedCoach(user, teamId) || isClubStaff(user, clubId);
}
