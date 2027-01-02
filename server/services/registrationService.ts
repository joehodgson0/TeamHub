import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  clubs,
  feeAssignments,
  feeEnrollments,
  membershipPaymentScheduleItems,
  membershipSubscriptions,
  paymentWaivers,
  playerGuardians,
  playerRegistrations,
  players,
  teams,
  users,
  type FeeAssignment,
  type MembershipPaymentScheduleItem,
  type MembershipSubscription,
} from "@shared/schema";
import { evaluateRegistrationReadiness, isRegistrationFormComplete } from "@shared/registration-readiness";
import { isMedicalDetailsComplete } from "@shared/dependent-status";
import { unifyRegistrationPaymentState } from "@shared/registration-payment";
import { isCurrentMembershipStatus } from "@shared/membership-package-rules";
import { splitPlayerName } from "@shared/player-name";
import { actorHasClubPermission, canManageClub, canPromoteTeam, isClubWideStaff, loadActor, membershipRolesForClub } from "./clubAccess";
import { minimisePlayerFields } from "@shared/staff-permissions";
import { getRequiredConsentState } from "./consentService";
import { RegistrationError } from "./registrationErrors";
import { dependentDateKey, normalizeDependentName } from "./dependentIdentity";

function trialExpiryFromClub(trialExpiryDays: number | null | undefined, startedAt: Date): Date | null {
  if (!trialExpiryDays || trialExpiryDays <= 0) return null;
  return new Date(startedAt.getTime() + trialExpiryDays * 24 * 60 * 60 * 1000);
}

export async function ensurePlayerRegistration(playerId: string) {
  const [existing] = await db.select().from(playerRegistrations).where(eq(playerRegistrations.playerId, playerId)).limit(1);
  if (existing) return existing;
  const player = await storage.getPlayer(playerId);
  if (!player) throw new RegistrationError("Player not found", 404);
  const team = await storage.getTeam(player.teamId);
  if (!team) throw new RegistrationError("Team not found", 404);
  const [created] = await db.insert(playerRegistrations).values({
    id: `preg_${randomUUID()}`,
    playerId,
    clubId: team.clubId,
    teamId: team.id,
    membershipStatus: "full_member",
    registrationStatus: "promoted",
  }).returning();
  return created;
}

export async function startPlayerRegistration(params: {
  parentUserId: string;
  name: string;
  dateOfBirth: Date;
  teamCode: string;
}) {
  const parent = await storage.getUser(params.parentUserId);
  if (!parent || !parent.roles?.includes("parent")) {
    throw new RegistrationError("Only parents or guardians can add a dependant", 403);
  }
  const team = await storage.getTeamByCode(params.teamCode.trim().toUpperCase());
  if (!team) throw new RegistrationError("No team found with that code", 404);

  const teamPlayers = await storage.getPlayersByTeamId(team.id);
  const duplicate = teamPlayers.find((player) =>
    normalizeDependentName(player.name) === normalizeDependentName(params.name)
    && dependentDateKey(player.dateOfBirth) === dependentDateKey(params.dateOfBirth),
  );
  if (duplicate) {
    throw new RegistrationError(
      "This dependant is already registered with the team. Ask an existing parent or the team coach to link your account instead.",
      409,
    );
  }

  const [club] = await db.select().from(clubs).where(eq(clubs.id, team.clubId)).limit(1);
  if (!club) throw new RegistrationError("Club not found", 404);

  if (!parent.clubId) {
    await storage.updateUser(parent.id, { clubId: team.clubId, activeClubId: team.clubId });
  }
  const existingMembership = parent.clubMemberships?.find((membership) => membership.clubId === team.clubId);
  if (!existingMembership) {
    await storage.upsertClubMembership(parent.id, team.clubId, ["parent"]);
  }

  const startedAt = new Date();
  const named = splitPlayerName(params.name);
  const [player] = await db.insert(players).values({
    id: `player_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    name: named.name,
    dateOfBirth: params.dateOfBirth,
    teamId: team.id,
    parentId: parent.id,
    attendance: 0,
    totalEvents: 0,
    firstName: named.firstName,
    lastName: named.lastName,
  }).returning();
  await db.insert(playerGuardians).values({ playerId: player.id, userId: parent.id }).onConflictDoNothing();
  await storage.updateTeam(team.id, {
    playerIds: [...new Set([...(team.playerIds || []), player.id])],
  });

  const [registration] = await db.insert(playerRegistrations).values({
    id: `preg_${randomUUID()}`,
    playerId: player.id,
    clubId: team.clubId,
    teamId: team.id,
    membershipStatus: "trialist",
    registrationStatus: "draft",
    trialStartedAt: startedAt,
    trialExpiresAt: trialExpiryFromClub(club.trialExpiryDays, startedAt),
  }).returning();

  return { player, team, registration };
}

export async function saveRegistrationDraft(params: {
  playerId: string;
  actorUserId: string;
  draft: Record<string, unknown>;
}) {
  if (!(await storage.isPlayerGuardian(params.playerId, params.actorUserId))) {
    throw new RegistrationError("You can only update registration for your own linked children", 403);
  }
  const registration = await ensurePlayerRegistration(params.playerId);
  const updates: Record<string, unknown> = {};
  const allowed = [
    "firstName", "lastName", "faNumber", "streetAddress1", "streetAddress2", "streetAddress3", "streetAddress4",
    "townCity", "countyRegion", "postCode", "country", "additionalRequirements", "declaredLearningDisability",
    "additionalInformation", "doctorName", "doctorPhone", "doctorAddress", "emergencyContacts",
  ];
  for (const key of allowed) {
    if (params.draft[key] !== undefined) updates[key] = params.draft[key];
  }
  if (typeof params.draft.dateOfBirth === "string" && params.draft.dateOfBirth) {
    updates.dateOfBirth = new Date(params.draft.dateOfBirth);
  }
  if (typeof params.draft.firstName === "string" || typeof params.draft.lastName === "string") {
    const player = await storage.getPlayer(params.playerId);
    const firstName = typeof params.draft.firstName === "string" ? params.draft.firstName : player?.firstName;
    const lastName = typeof params.draft.lastName === "string" ? params.draft.lastName : player?.lastName;
    if (firstName || lastName) updates.name = `${firstName || ""} ${lastName || ""}`.trim();
  }
  if (Object.keys(updates).length > 0) {
    await storage.updatePlayer(params.playerId, updates as any);
  }
  const [updated] = await db.update(playerRegistrations).set({
    draftPayload: { ...(registration.draftPayload || {}), ...params.draft },
    registrationStatus: registration.membershipStatus === "full_member" ? registration.registrationStatus : "in_progress",
    updatedAt: new Date(),
  }).where(eq(playerRegistrations.id, registration.id)).returning();
  return updated;
}

async function paymentState(playerId: string) {
  const enrollments = await db.select().from(feeEnrollments).where(and(
    eq(feeEnrollments.playerId, playerId),
    eq(feeEnrollments.status, "active"),
  ));
  const assignments = await db.select().from(feeAssignments).where(eq(feeAssignments.playerId, playerId));
  const ordered = [...assignments].sort((left, right) => {
    const leftInstallment = left.installmentNumber ?? Number.MAX_SAFE_INTEGER;
    const rightInstallment = right.installmentNumber ?? Number.MAX_SAFE_INTEGER;
    if (leftInstallment !== rightInstallment) return leftInstallment - rightInstallment;
    return left.createdAt.getTime() - right.createdAt.getTime();
  });
  const initial = ordered[0];
  const legacyHasSchedule = enrollments.length > 0 || assignments.length > 0;
  const legacyInitialPaid = Boolean(initial && (initial.status === "paid" || initial.amountPaid >= initial.amountDue));
  const legacyPendingBalancePence = (assignments as FeeAssignment[])
    .filter((assignment) => assignment.status !== "paid" && assignment.status !== "cancelled")
    .reduce((sum, assignment) => sum + Math.max(0, assignment.amountDue - assignment.amountPaid), 0);

  const subscriptions: MembershipSubscription[] = await db.select().from(membershipSubscriptions).where(eq(membershipSubscriptions.playerId, playerId));
  const current = subscriptions.find((row) => isCurrentMembershipStatus(row.status)) || null;
  const membershipSchedule = current
    ? await db.select().from(membershipPaymentScheduleItems).where(eq(membershipPaymentScheduleItems.subscriptionId, current.id))
    : [];
  const unified = unifyRegistrationPaymentState({
    membership: current ? { title: current.purchasedTitle, schedule: membershipSchedule } : null,
    legacyHasSchedule,
    legacyInitialPaid,
    legacyPendingBalancePence,
  });
  const [waiver] = await db.select().from(paymentWaivers).where(eq(paymentWaivers.playerId, playerId)).limit(1);
  return {
    ...unified,
    waiver: waiver || null,
    assignments,
    membershipSchedule,
    membershipStatus: current?.status || null,
  };
}

export async function getRegistrationReadiness(playerId: string) {
  const player = await storage.getPlayer(playerId);
  if (!player) throw new RegistrationError("Player not found", 404);
  const registration = await ensurePlayerRegistration(playerId);
  const consent = await getRequiredConsentState(playerId, registration.clubId);
  const payments = await paymentState(playerId);
  const evaluation = evaluateRegistrationReadiness({
    player,
    requiredPolicyIds: consent.requiredPolicyIds,
    acceptedRequiredPolicyIds: consent.acceptedRequiredPolicyIds,
    hasPaymentSchedule: payments.hasPaymentSchedule,
    initialPaymentPaid: payments.initialPaymentPaid,
    hasPaymentWaiver: Boolean(payments.waiver),
  });
  if (registration.membershipStatus === "trialist") {
    await db.update(playerRegistrations).set({
      registrationStatus: evaluation.ready ? "ready" : (isRegistrationFormComplete(player) ? "in_progress" : "draft"),
      updatedAt: new Date(),
    }).where(eq(playerRegistrations.id, registration.id));
  }
  return {
    ...evaluation,
    membershipStatus: registration.membershipStatus,
    registrationStatus: evaluation.ready && registration.membershipStatus === "trialist" ? "ready" : registration.registrationStatus,
    trialExpiresAt: registration.trialExpiresAt,
    outstandingConsent: consent.outstanding,
    medicalComplete: isMedicalDetailsComplete(player),
    waiver: payments.waiver,
    promotedBy: registration.promotedBy,
    promotedAt: registration.promotedAt,
    payment: {
      source: payments.source,
      packageTitle: payments.packageTitle,
      pendingBalancePence: payments.pendingBalancePence,
      membershipStatus: payments.membershipStatus,
      schedule: (payments.membershipSchedule as MembershipPaymentScheduleItem[]).map((item) => ({
        id: item.id,
        kind: item.kind,
        description: item.description,
        amountPence: item.amountPence,
        amountPaidPence: item.amountPaidPence,
        dueDate: item.dueDate,
        status: item.status,
      })),
    },
  };
}

export async function getParentRegistrationDashboard(parentUserId: string) {
  const children = await storage.getPlayersByParentId(parentUserId);
  const rows = [];
  for (const child of children) {
    const team = await storage.getTeam(child.teamId);
    const readiness = await getRegistrationReadiness(child.id);
    rows.push({
      ...readiness,
      playerId: child.id,
      playerName: child.name,
      teamId: child.teamId,
      teamName: team?.name || "Team",
      clubId: team?.clubId,
    });
  }
  return rows;
}

export async function recordPaymentWaiver(params: {
  playerId: string;
  actorUserId: string;
  reason: string;
}) {
  const registration = await ensurePlayerRegistration(params.playerId);
  if (!(await canManageClub(params.actorUserId, registration.clubId))) {
    throw new RegistrationError("Only club managers can authorise an initial-payment waiver", 403);
  }
  const [existing] = await db.select().from(paymentWaivers).where(eq(paymentWaivers.playerId, params.playerId)).limit(1);
  if (existing) return existing;
  const [waiver] = await db.insert(paymentWaivers).values({
    id: `waiver_${randomUUID()}`,
    playerId: params.playerId,
    clubId: registration.clubId,
    authorisedBy: params.actorUserId,
    reason: params.reason.trim(),
  }).returning();
  return waiver;
}

export async function promoteTrialist(params: { playerId: string; actorUserId: string }) {
  const registration = await ensurePlayerRegistration(params.playerId);
  if (!(await canPromoteTeam(params.actorUserId, registration.teamId, registration.clubId))) {
    throw new RegistrationError("Only a coach assigned to this team or a club manager can promote a trialist", 403);
  }
  if (registration.membershipStatus === "full_member") {
    throw new RegistrationError("This player is already a full member", 409);
  }
  const readiness = await getRegistrationReadiness(params.playerId);
  if (!readiness.ready) {
    throw new RegistrationError("Promotion is blocked until registration is complete", 409, readiness.missing);
  }
  const promotedAt = new Date();
  const [updated] = await db.update(playerRegistrations).set({
    membershipStatus: "full_member",
    registrationStatus: "promoted",
    promotedBy: params.actorUserId,
    promotedAt,
    updatedAt: promotedAt,
  }).where(eq(playerRegistrations.id, registration.id)).returning();
  return updated;
}

export async function updateClubTrialExpiry(params: {
  clubId: string;
  actorUserId: string;
  trialExpiryDays: number | null;
}) {
  if (!(await canManageClub(params.actorUserId, params.clubId))) {
    throw new RegistrationError("Only club managers can configure trial expiry", 403);
  }
  const [club] = await db.update(clubs).set({ trialExpiryDays: params.trialExpiryDays }).where(eq(clubs.id, params.clubId)).returning();
  if (!club) throw new RegistrationError("Club not found", 404);
  return club;
}

export async function getClubRegistrationReadiness(clubId: string, actorUserId: string) {
  const actor = await loadActor(actorUserId);
  if (!isClubWideStaff(actor, clubId) || !actorHasClubPermission(actor, clubId, "registrations.view")) {
    throw new RegistrationError("You cannot view club-wide registration readiness", 403);
  }
  const clubTeams = await storage.getTeamsByClubId(clubId);
  const rows = [];
  for (const team of clubTeams) {
    const teamPlayers = await storage.getPlayersByTeamId(team.id);
    for (const player of teamPlayers) {
      rows.push({
        ...(await getRegistrationReadiness(player.id)),
        playerId: player.id,
        playerName: player.name,
        teamId: team.id,
        teamName: team.name,
      });
    }
  }
  return rows;
}

export async function getTeamRegistrationReadiness(teamId: string, actorUserId: string) {
  const team = await storage.getTeam(teamId);
  if (!team) throw new RegistrationError("Team not found", 404);
  if (!(await canPromoteTeam(actorUserId, team.id, team.clubId))) {
    throw new RegistrationError("You cannot view registration readiness for this team", 403);
  }
  const teamPlayers = await storage.getPlayersByTeamId(teamId);
  const rows = [];
  for (const player of teamPlayers) {
    rows.push({
      ...(await getRegistrationReadiness(player.id)),
      playerId: player.id,
      playerName: player.name,
    });
  }
  return rows;
}

async function canViewRegistration(actorUserId: string, teamId: string, clubId: string) {
  if (await canPromoteTeam(actorUserId, teamId, clubId)) return true;
  const actor = await loadActor(actorUserId);
  if (!actorHasClubPermission(actor, clubId, "registrations.view")) return false;
  if (isClubWideStaff(actor, clubId)) return true;
  return Boolean(actor?.teamIds?.includes(teamId));
}

export async function getRegistrationForActor(playerId: string, actorUserId: string) {
  const player = await storage.getPlayer(playerId);
  if (!player) throw new RegistrationError("Player not found", 404);
  const registration = await ensurePlayerRegistration(playerId);
  const isGuardian = await storage.isPlayerGuardian(playerId, actorUserId);
  const canStaff = await canViewRegistration(actorUserId, registration.teamId, registration.clubId);
  if (!isGuardian && !canStaff) {
    throw new RegistrationError("You cannot view this registration", 403);
  }
  const actor = await loadActor(actorUserId);
  const visiblePlayer = minimisePlayerFields(
    player as unknown as Record<string, unknown>,
    membershipRolesForClub(actor, registration.clubId),
    { fullAccess: isGuardian },
  );
  return {
    player: visiblePlayer,
    registration,
    readiness: await getRegistrationReadiness(playerId),
  };
}

export async function markAcceptedTrialist(playerId: string) {
  const player = await storage.getPlayer(playerId);
  if (!player) return;
  const team = await storage.getTeam(player.teamId);
  if (!team) return;
  const [club] = await db.select().from(clubs).where(eq(clubs.id, team.clubId)).limit(1);
  const startedAt = new Date();
  await db.insert(playerRegistrations).values({
    id: `preg_${randomUUID()}`,
    playerId,
    clubId: team.clubId,
    teamId: team.id,
    membershipStatus: "trialist",
    registrationStatus: "draft",
    trialStartedAt: startedAt,
    trialExpiresAt: trialExpiryFromClub(club?.trialExpiryDays, startedAt),
  }).onConflictDoNothing();
}
