import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  clubMemberships,
  staffRoleAudits,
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
}) {
  await db.insert(staffRoleAudits).values({
    id: `staff_audit_${randomUUID()}`,
    actorUserId: params.actorUserId,
    targetUserId: params.targetUserId,
    clubId: params.clubId,
    action: params.action,
    role: params.role,
  });
}

async function syncFinanceFlag(userId: string) {
  const memberships = await storage.getClubMembershipsForUser(userId);
  const [stored] = await db.select({ roles: users.roles }).from(users).where(eq(users.id, userId));
  if (!stored) return;
  const nextRoles = new Set<AppRole>((stored.roles || []) as AppRole[]);
  const hasFinance = memberships.some((membership) => membership.roles.includes("finance"));
  if (hasFinance) nextRoles.add("finance");
  else nextRoles.delete("finance");
  await storage.updateUser(userId, { roles: [...nextRoles] as User["roles"] });
}

export async function listClubStaff(clubId: string, actorUserId: string) {
  await requireStaffManager(actorUserId, clubId);
  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      membershipRoles: clubMemberships.roles,
    })
    .from(clubMemberships)
    .innerJoin(users, eq(users.id, clubMemberships.userId))
    .where(eq(clubMemberships.clubId, clubId));

  return rows.map((row: {
    userId: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    membershipRoles: ClubRole[] | null;
  }) => ({
    userId: row.userId,
    email: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    roles: row.membershipRoles || [],
    staffRoles: (row.membershipRoles || []).filter((role: ClubRole) => isAssignableStaffRole(role)),
  }));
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
    role: AssignableStaffRole;
    createdAt: Date;
  }) => ({
    id: row.id,
    actorUserId: row.actorUserId,
    actorEmail: row.actorEmail,
    targetUserId: row.targetUserId,
    action: row.action,
    role: row.role,
    createdAt: row.createdAt,
  }));
}

export async function assignStaffRole(params: {
  actorUserId: string;
  clubId: string;
  role: string;
  userId?: string;
  email?: string;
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
  if (current.has(params.role)) {
    return { userId: target.id, roles: [...current] };
  }
  current.add(params.role);
  await storage.upsertClubMembership(target.id, params.clubId, [...current]);
  if (params.role === "finance") await syncFinanceFlag(target.id);
  await writeAudit({
    actorUserId: actor.id,
    targetUserId: target.id,
    clubId: params.clubId,
    action: "assign",
    role: params.role,
  });
  return { userId: target.id, roles: [...current] };
}

export async function removeStaffRole(params: {
  actorUserId: string;
  clubId: string;
  userId: string;
  role: string;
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
  current.delete(params.role);
  const remaining = [...current];
  if (remaining.length === 0) remaining.push(...PRESERVED_MEMBERSHIP_ROLES.filter((role) => membership?.roles.includes(role)));
  await storage.upsertClubMembership(target.id, params.clubId, remaining);
  if (params.role === "finance") await syncFinanceFlag(target.id);
  await writeAudit({
    actorUserId: actor.id,
    targetUserId: target.id,
    clubId: params.clubId,
    action: "remove",
    role: params.role,
  });
  return { userId: target.id, roles: remaining };
}

export function assignableStaffRoles() {
  return [...ASSIGNABLE_STAFF_ROLES];
}
