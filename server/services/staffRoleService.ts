import { randomUUID } from "node:crypto";
import { desc, eq, inArray } from "drizzle-orm";
import {
  clubMemberships,
  staffRoleAudits,
  teams,
  users,
  type AssignableStaffRole,
  type ClubRole,
  type User,
} from "@shared/schema";
import { ASSIGNABLE_STAFF_ROLES, isAssignableStaffRole } from "@shared/staff-permissions";
import { db } from "../db";
import { storage } from "../storage";
import { canManageClubStaff, loadActor } from "./clubAccess";
import type { AppRole } from "@shared/staff-permissions";

export class StaffRoleError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "StaffRoleError";
  }
}

const PRESERVED_MEMBERSHIP_ROLES: ClubRole[] = ["parent", "clubManager"];

async function requireStaffManager(actorUserId: string, clubId: string): Promise<User> {
  const actor = await loadActor(actorUserId);
  if (!actor) throw new StaffRoleError("Unauthorized", 401);
  if (!canManageClubStaff(actor, clubId)) {
    throw new StaffRoleError("Only a club manager can assign staff roles in this club", 403);
  }
  return actor;
}

async function loadClubMember(clubId: string, input: { userId?: string; email?: string }) {
  const user = input.userId
    ? await storage.getUser(input.userId)
    : input.email
      ? await storage.getUserByEmail(input.email)
      : undefined;
  if (!user) throw new StaffRoleError("That person does not have an account in this club", 404);
  const membership = user.clubMemberships?.find((entry) => entry.clubId === clubId);
  const belongs = Boolean(membership) || user.clubId === clubId || user.activeClubId === clubId;
  if (!belongs) throw new StaffRoleError("Staff roles can only be assigned to people in this club", 403);
  return user;
}

async function writeAudit(params: {
  actorUserId: string;
  targetUserId: string;
  clubId: string;
  action: "assign" | "remove";
  role: AssignableStaffRole;
  teamId?: string | null;
}) {
  await db.insert(staffRoleAudits).values({
    id: `staff_audit_${randomUUID()}`,
    actorUserId: params.actorUserId,
    targetUserId: params.targetUserId,
    clubId: params.clubId,
    action: params.action,
    role: params.role,
    teamId: params.teamId ?? null,
  });
}

async function storedUserRow(userId: string): Promise<{ roles: User["roles"]; teamIds: string[] } | undefined> {
  const [stored] = await db
    .select({ roles: users.roles, teamIds: users.teamIds })
    .from(users)
    .where(eq(users.id, userId));
  return stored;
}

async function clubTeamRecords(clubId: string): Promise<Array<{ id: string; name: string }>> {
  return db.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.clubId, clubId));
}

async function assertTeamsInClub(clubId: string, teamIds: string[]) {
  const unique = [...new Set(teamIds)];
  if (unique.length === 0) throw new StaffRoleError("Assign a coach to at least one team", 400);
  const rows: Array<{ id: string; clubId: string }> = await db.select({ id: teams.id, clubId: teams.clubId }).from(teams).where(inArray(teams.id, unique));
  if (rows.length !== unique.length || rows.some((team) => team.clubId !== clubId)) {
    throw new StaffRoleError("One or more teams are outside this club", 403);
  }
  return unique;
}

async function assignedClubTeamIds(userId: string, clubId: string): Promise<string[]> {
  const stored = await storedUserRow(userId);
  const clubTeams = new Set((await clubTeamRecords(clubId)).map((team: { id: string }) => team.id));
  return (stored?.teamIds || []).filter((teamId: string) => clubTeams.has(teamId));
}

async function syncCoachFlag(userId: string) {
  const memberships = await storage.getClubMembershipsForUser(userId);
  const stored = await storedUserRow(userId);
  if (!stored) return;
  const nextRoles = new Set<AppRole>((stored.roles || []) as AppRole[]);
  const hasCoach = memberships.some((membership: { roles: string[] }) => membership.roles.includes("coach"));
  if (hasCoach) nextRoles.add("coach");
  else nextRoles.delete("coach");
  await db.update(users).set({ roles: [...nextRoles] as User["roles"], updatedAt: new Date() }).where(eq(users.id, userId));
}

async function syncFinanceFlag(userId: string) {
  const memberships = await storage.getClubMembershipsForUser(userId);
  const stored = await storedUserRow(userId);
  if (!stored) return;
  const nextRoles = new Set<AppRole>((stored.roles || []) as AppRole[]);
  const hasFinance = memberships.some((membership) => membership.roles.includes("finance"));
  if (hasFinance) nextRoles.add("finance");
  else nextRoles.delete("finance");
  await db.update(users).set({ roles: [...nextRoles] as User["roles"], updatedAt: new Date() }).where(eq(users.id, userId));
}

async function replaceStoredTeamIds(userId: string, teamIds: string[]) {
  await db.update(users).set({ teamIds, updatedAt: new Date() }).where(eq(users.id, userId));
}

export async function listClubStaff(clubId: string, actorUserId: string) {
  await requireStaffManager(actorUserId, clubId);
  const clubTeams = await clubTeamRecords(clubId);
  const clubTeamIds = new Set(clubTeams.map((team: { id: string }) => team.id));
  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      membershipRoles: clubMemberships.roles,
      teamIds: users.teamIds,
    })
    .from(clubMemberships)
    .innerJoin(users, eq(users.id, clubMemberships.userId))
    .where(eq(clubMemberships.clubId, clubId));

  return {
    teams: clubTeams,
    staff: rows.map((row: {
      userId: string;
      email: string;
      firstName: string | null;
      lastName: string | null;
      membershipRoles: ClubRole[] | null;
      teamIds: string[] | null;
    }) => {
      const assignedTeamIds = (row.teamIds || []).filter((teamId) => clubTeamIds.has(teamId));
      return {
        userId: row.userId,
        email: row.email,
        firstName: row.firstName,
        lastName: row.lastName,
        roles: row.membershipRoles || [],
        staffRoles: (row.membershipRoles || []).filter((role: ClubRole) => isAssignableStaffRole(role)),
        teamIds: assignedTeamIds,
        teams: clubTeams.filter((team: { id: string; name: string }) => assignedTeamIds.includes(team.id)),
      };
    }),
  };
}

export async function listStaffRoleAudits(clubId: string, actorUserId: string) {
  await requireStaffManager(actorUserId, clubId);
  const rows = await db
    .select({
      id: staffRoleAudits.id,
      actorUserId: staffRoleAudits.actorUserId,
      targetUserId: staffRoleAudits.targetUserId,
      action: staffRoleAudits.action,
      role: staffRoleAudits.role,
      teamId: staffRoleAudits.teamId,
      createdAt: staffRoleAudits.createdAt,
      actorEmail: users.email,
    })
    .from(staffRoleAudits)
    .innerJoin(users, eq(users.id, staffRoleAudits.actorUserId))
    .where(eq(staffRoleAudits.clubId, clubId))
    .orderBy(desc(staffRoleAudits.createdAt));
  return rows.map((row: {
    id: string;
    actorUserId: string;
    actorEmail: string;
    targetUserId: string;
    action: "assign" | "remove";
    role: string;
    teamId: string | null;
    createdAt: Date;
  }) => ({
    id: row.id,
    actorUserId: row.actorUserId,
    actorEmail: row.actorEmail,
    targetUserId: row.targetUserId,
    action: row.action,
    role: row.role,
    teamId: row.teamId,
    createdAt: row.createdAt,
  }));
}

export async function assignStaffRole(params: {
  actorUserId: string;
  clubId: string;
  role: string;
  userId?: string;
  email?: string;
  teamIds?: string[];
}) {
  if (!isAssignableStaffRole(params.role)) {
    throw new StaffRoleError("That role cannot be assigned from staff management", 400);
  }
  const actor = await requireStaffManager(params.actorUserId, params.clubId);
  const target = await loadClubMember(params.clubId, params);
  if (target.id === actor.id) {
    throw new StaffRoleError("You cannot grant a staff role to yourself", 403);
  }

  const membership = target.clubMemberships?.find((entry) => entry.clubId === params.clubId);
  const current = new Set<ClubRole>(membership?.roles || []);
  const requestedTeams = params.role === "coach" ? await assertTeamsInClub(params.clubId, params.teamIds || []) : [];

  if (params.role !== "coach" && current.has(params.role)) {
    return { userId: target.id, roles: [...current], teamIds: await assignedClubTeamIds(target.id, params.clubId) };
  }

  if (!current.has(params.role)) {
    current.add(params.role);
    await storage.upsertClubMembership(target.id, params.clubId, [...current]);
  }
  if (params.role === "finance") await syncFinanceFlag(target.id);

  if (params.role === "coach") {
    await syncCoachFlag(target.id);
    const stored = await storedUserRow(target.id);
    const existing = new Set<string>(stored?.teamIds || []);
    const newlyAssigned = requestedTeams.filter((teamId) => !existing.has(teamId));
    if (newlyAssigned.length === 0 && membership?.roles.includes("coach")) {
      return { userId: target.id, roles: [...current], teamIds: await assignedClubTeamIds(target.id, params.clubId) };
    }
    for (const teamId of requestedTeams) existing.add(teamId);
    await replaceStoredTeamIds(target.id, [...existing]);
    const auditTeams = newlyAssigned.length > 0 ? newlyAssigned : requestedTeams;
    for (const teamId of auditTeams) {
      await writeAudit({
        actorUserId: actor.id,
        targetUserId: target.id,
        clubId: params.clubId,
        action: "assign",
        role: "coach",
        teamId,
      });
    }
    return { userId: target.id, roles: [...current], teamIds: await assignedClubTeamIds(target.id, params.clubId) };
  }

  await writeAudit({
    actorUserId: actor.id,
    targetUserId: target.id,
    clubId: params.clubId,
    action: "assign",
    role: params.role,
  });
  return { userId: target.id, roles: [...current], teamIds: await assignedClubTeamIds(target.id, params.clubId) };
}

export async function removeStaffRole(params: {
  actorUserId: string;
  clubId: string;
  userId: string;
  role: string;
  teamId?: string;
}) {
  if (!isAssignableStaffRole(params.role)) {
    throw new StaffRoleError("That role cannot be removed from staff management", 400);
  }
  const actor = await requireStaffManager(params.actorUserId, params.clubId);
  if (params.userId === actor.id) {
    throw new StaffRoleError("You cannot change your own staff roles", 403);
  }
  const target = await loadClubMember(params.clubId, { userId: params.userId });
  const membership = target.clubMemberships?.find((entry) => entry.clubId === params.clubId);
  const current = new Set<ClubRole>(membership?.roles || []);
  if (!current.has(params.role)) {
    throw new StaffRoleError("That person does not hold this staff role", 404);
  }

  if (params.role === "coach" && params.teamId) {
    await assertTeamsInClub(params.clubId, [params.teamId]);
    const stored = await storedUserRow(target.id);
    const currentTeamIds = stored?.teamIds || [];
    if (!currentTeamIds.includes(params.teamId)) {
      throw new StaffRoleError("That coach is not assigned to this team", 404);
    }
    await replaceStoredTeamIds(target.id, currentTeamIds.filter((teamId: string) => teamId !== params.teamId));
    await writeAudit({
      actorUserId: actor.id,
      targetUserId: target.id,
      clubId: params.clubId,
      action: "remove",
      role: "coach",
      teamId: params.teamId,
    });
    return {
      userId: target.id,
      roles: [...current],
      teamIds: await assignedClubTeamIds(target.id, params.clubId),
    };
  }

  current.delete(params.role);
  const remaining = [...current];
  if (remaining.length === 0) remaining.push(...PRESERVED_MEMBERSHIP_ROLES.filter((role) => membership?.roles.includes(role)));
  await storage.upsertClubMembership(target.id, params.clubId, remaining);
  if (params.role === "finance") await syncFinanceFlag(target.id);
  if (params.role === "coach") {
    const clubTeams = new Set((await clubTeamRecords(params.clubId)).map((team: { id: string }) => team.id));
    const stored = await storedUserRow(target.id);
    const kept = (stored?.teamIds || []).filter((teamId: string) => !clubTeams.has(teamId));
    const removed = (stored?.teamIds || []).filter((teamId: string) => clubTeams.has(teamId));
    await replaceStoredTeamIds(target.id, kept);
    await syncCoachFlag(target.id);
    if (removed.length === 0) {
      await writeAudit({
        actorUserId: actor.id,
        targetUserId: target.id,
        clubId: params.clubId,
        action: "remove",
        role: "coach",
      });
    } else {
      for (const teamId of removed) {
        await writeAudit({
          actorUserId: actor.id,
          targetUserId: target.id,
          clubId: params.clubId,
          action: "remove",
          role: "coach",
          teamId,
        });
      }
    }
    return { userId: target.id, roles: remaining, teamIds: await assignedClubTeamIds(target.id, params.clubId) };
  }
  await writeAudit({
    actorUserId: actor.id,
    targetUserId: target.id,
    clubId: params.clubId,
    action: "remove",
    role: params.role,
  });
  return { userId: target.id, roles: remaining, teamIds: await assignedClubTeamIds(target.id, params.clubId) };
}

export function assignableStaffRoles() {
  return [...ASSIGNABLE_STAFF_ROLES];
}
