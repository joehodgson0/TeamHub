import { storage } from "../storage";
import type { User } from "@shared/schema";
import {
  canAssignStaffRoles,
  canExportWelfare,
  canViewMedicalFields,
  hasPermission,
  isClubWideStaffRole,
  type Permission,
} from "@shared/staff-permissions";

export async function loadActor(userId: string): Promise<User | undefined> {
  return storage.getUser(userId);
}

export function membershipRolesForClub(user: User | undefined, clubId: string): string[] {
  if (!user) return [];
  const membership = user.clubMemberships?.find((entry) => entry.clubId === clubId);
  const roles = new Set<string>(membership?.roles || []);
  if (user.roles?.includes("admin") && (user.clubId === clubId || user.activeClubId === clubId)) {
    roles.add("admin");
  }
  if (user.roles?.includes("finance") && (user.clubId === clubId || user.activeClubId === clubId
    || user.clubMemberships?.some((entry) => entry.clubId === clubId))) {
    roles.add("finance");
  }
  if ((user.clubId === clubId || user.activeClubId === clubId) && user.roles) {
    for (const role of user.roles) roles.add(role);
  }
  return [...roles];
}

export function actorHasClubPermission(user: User | undefined, clubId: string, permission: Permission): boolean {
  return hasPermission(membershipRolesForClub(user, clubId), permission);
}

export function isClubStaff(user: User | undefined, clubId: string): boolean {
  if (!user) return false;
  if (user.roles?.includes("admin") && (user.clubId === clubId || user.activeClubId === clubId)) return true;
  return user.clubMemberships?.some(
    (membership) => membership.clubId === clubId && membership.roles.includes("clubManager"),
  ) === true || (user.roles?.includes("clubManager") === true && (user.clubId === clubId || user.activeClubId === clubId));
}

export function isClubWideStaff(user: User | undefined, clubId: string): boolean {
  if (!user) return false;
  if (isClubStaff(user, clubId)) return true;
  return membershipRolesForClub(user, clubId).some((role) => isClubWideStaffRole(role));
}

export function isAssignedCoach(user: User | undefined, teamId: string): boolean {
  return Boolean(user?.roles?.includes("coach") && user.teamIds?.includes(teamId));
}

export async function canManageClub(userId: string, clubId: string): Promise<boolean> {
  return isClubStaff(await loadActor(userId), clubId);
}

export function isClubFinance(user: User | undefined, clubId: string): boolean {
  if (!user) return false;
  if (actorHasClubPermission(user, clubId, "fees.view") && (
    user.roles?.includes("finance")
    || user.clubMemberships?.some((membership) => membership.clubId === clubId && membership.roles.includes("finance"))
  )) {
    return user.clubId === clubId || user.activeClubId === clubId
      || user.clubMemberships?.some((membership) => membership.clubId === clubId) === true;
  }
  return false;
}

export async function canViewClubFinance(userId: string, clubId: string): Promise<boolean> {
  const user = await loadActor(userId);
  return isClubStaff(user, clubId) || isClubFinance(user, clubId) || actorHasClubPermission(user, clubId, "fees.view");
}

export async function canPromoteTeam(userId: string, teamId: string, clubId: string): Promise<boolean> {
  const user = await loadActor(userId);
  if (isAssignedCoach(user, teamId) || isClubStaff(user, clubId)) return true;
  if (isClubWideStaff(user, clubId) && actorHasClubPermission(user, clubId, "registrations.promote")) {
    const team = await storage.getTeam(teamId);
    return team?.clubId === clubId;
  }
  return false;
}

export function canViewPlayerMedical(user: User | undefined, clubId: string): boolean {
  return canViewMedicalFields(membershipRolesForClub(user, clubId));
}

export function canExportClubWelfare(user: User | undefined, clubId: string): boolean {
  return canExportWelfare(membershipRolesForClub(user, clubId));
}

export function canManageClubStaff(user: User | undefined, clubId: string): boolean {
  return canAssignStaffRoles(membershipRolesForClub(user, clubId));
}
