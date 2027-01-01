import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  clubPolicies,
  clubPolicyVersions,
  playerRegistrations,
  players,
  policyResponses,
  teams,
  type ClubPolicy,
  type ClubPolicyVersion,
  type Player,
  type PolicyResponse,
  type Team,
  type PlayerRegistration,
} from "@shared/schema";
import { outstandingConsentActions, requiredConsentSatisfied } from "@shared/consent-rules";
import { actorHasClubPermission, canManageClub, isClubStaff, isClubWideStaff, loadActor } from "./clubAccess";
import { RegistrationError } from "./registrationErrors";

async function requirePolicyManager(actorUserId: string, clubId: string) {
  const actor = await loadActor(actorUserId);
  if (!(await canManageClub(actorUserId, clubId)) && !actorHasClubPermission(actor, clubId, "policies.manage")) {
    throw new RegistrationError("Only authorised club staff can manage policies", 403);
  }
}

async function getPlayerClub(playerId: string) {
  const player = await storage.getPlayer(playerId);
  if (!player) throw new RegistrationError("Player not found", 404);
  const team = await storage.getTeam(player.teamId);
  if (!team) throw new RegistrationError("Team not found", 404);
  return { player, team, clubId: team.clubId };
}

async function assertCanViewPlayerConsent(playerId: string, actorUserId: string) {
  const { player, team } = await getPlayerClub(playerId);
  if (await storage.isPlayerGuardian(player.id, actorUserId)) return { player, team };
  const actor = await loadActor(actorUserId);
  if (
    isClubStaff(actor, team.clubId)
    || (isClubWideStaff(actor, team.clubId) && actorHasClubPermission(actor, team.clubId, "consent.view"))
    || (actor?.roles?.includes("coach") && actor.teamIds?.includes(team.id))
  ) {
    return { player, team };
  }
  throw new RegistrationError("You cannot view this child's consent records", 403);
}

export async function listClubPolicies(clubId: string, actorUserId: string) {
  const actor = await loadActor(actorUserId);
  const membershipClubIds = new Set([
    actor?.clubId,
    actor?.activeClubId,
    ...(actor?.clubMemberships?.map((membership) => membership.clubId) || []),
  ].filter(Boolean));
  const parentPlayers = actor?.roles?.includes("parent") ? await storage.getPlayersByParentId(actorUserId) : [];
  for (const player of parentPlayers) {
    const team = await storage.getTeam(player.teamId);
    if (team) membershipClubIds.add(team.clubId);
  }
  if (!membershipClubIds.has(clubId) && !(await canManageClub(actorUserId, clubId))) {
    throw new RegistrationError("You cannot view this club's policies", 403);
  }

  const policies: ClubPolicy[] = await db.select().from(clubPolicies).where(eq(clubPolicies.clubId, clubId)).orderBy(clubPolicies.title);
  const policyIds = policies.map((policy) => policy.id);
  const versions: ClubPolicyVersion[] = policyIds.length
    ? await db.select().from(clubPolicyVersions).where(inArray(clubPolicyVersions.policyId, policyIds))
    : [];
  return policies.map((policy) => ({
    ...policy,
    versions: versions
      .filter((version) => version.policyId === policy.id)
      .sort((left, right) => right.version - left.version),
    currentBody: versions.find((version) => version.policyId === policy.id && version.version === policy.currentVersion)?.body || "",
  }));
}

export async function createClubPolicy(params: {
  clubId: string;
  actorUserId: string;
  title: string;
  body: string;
  required: boolean;
  programme?: string | null;
}) {
  await requirePolicyManager(params.actorUserId, params.clubId);
  const policyId = `policy_${randomUUID()}`;
  const versionId = `pver_${randomUUID()}`;
  const [policy] = await db.insert(clubPolicies).values({
    id: policyId,
    clubId: params.clubId,
    programme: params.programme || null,
    title: params.title.trim(),
    required: params.required,
    currentVersion: 1,
    createdBy: params.actorUserId,
  }).returning();
  const [version] = await db.insert(clubPolicyVersions).values({
    id: versionId,
    policyId,
    version: 1,
    body: params.body.trim(),
    publishedBy: params.actorUserId,
  }).returning();
  return { policy, version };
}

export async function publishClubPolicyVersion(params: {
  policyId: string;
  actorUserId: string;
  body: string;
  required?: boolean;
  title?: string;
}) {
  const [policy] = await db.select().from(clubPolicies).where(eq(clubPolicies.id, params.policyId)).limit(1);
  if (!policy) throw new RegistrationError("Policy not found", 404);
  await requirePolicyManager(params.actorUserId, policy.clubId);
  const nextVersion = policy.currentVersion + 1;
  const [version] = await db.insert(clubPolicyVersions).values({
    id: `pver_${randomUUID()}`,
    policyId: policy.id,
    version: nextVersion,
    body: params.body.trim(),
    publishedBy: params.actorUserId,
  }).returning();
  const [updated] = await db.update(clubPolicies).set({
    currentVersion: nextVersion,
    required: params.required ?? policy.required,
    title: params.title?.trim() || policy.title,
    updatedAt: new Date(),
  }).where(eq(clubPolicies.id, policy.id)).returning();
  return { policy: updated, version };
}

export async function acceptClubPolicy(params: {
  playerId: string;
  actorUserId: string;
  policyId: string;
  response: "accepted" | "declined";
}) {
  if (!(await storage.isPlayerGuardian(params.playerId, params.actorUserId))) {
    throw new RegistrationError("You can only respond for your own linked children", 403);
  }
  const { team } = await getPlayerClub(params.playerId);
  const [policy] = await db.select().from(clubPolicies).where(eq(clubPolicies.id, params.policyId)).limit(1);
  if (!policy || policy.clubId !== team.clubId) {
    throw new RegistrationError("Policy not found for this child's club", 404);
  }
  if (policy.required && params.response === "declined") {
    throw new RegistrationError("Required policies must be accepted to complete registration", 400);
  }
  const [version] = await db.select().from(clubPolicyVersions).where(and(
    eq(clubPolicyVersions.policyId, policy.id),
    eq(clubPolicyVersions.version, policy.currentVersion),
  )).limit(1);
  if (!version) throw new RegistrationError("Policy version not found", 404);

  const [record] = await db.insert(policyResponses).values({
    id: `presp_${randomUUID()}`,
    playerId: params.playerId,
    clubId: team.clubId,
    policyId: policy.id,
    policyVersionId: version.id,
    version: version.version,
    guardianUserId: params.actorUserId,
    response: params.response,
  }).returning();
  return record;
}

export async function getPlayerConsentHistory(params: { playerId: string; actorUserId: string }) {
  const { team } = await assertCanViewPlayerConsent(params.playerId, params.actorUserId);
  const policies = await db.select().from(clubPolicies).where(eq(clubPolicies.clubId, team.clubId));
  const responses = await db.select().from(policyResponses)
    .where(eq(policyResponses.playerId, params.playerId))
    .orderBy(desc(policyResponses.createdAt));
  return { policies, responses };
}

export async function getRequiredConsentState(playerId: string, clubId: string) {
  const policies: ClubPolicy[] = await db.select().from(clubPolicies).where(eq(clubPolicies.clubId, clubId));
  const responses: PolicyResponse[] = await db.select().from(policyResponses).where(eq(policyResponses.playerId, playerId));
  const mapped = responses.map((response) => ({
    policyId: response.policyId,
    version: response.version,
    guardianUserId: response.guardianUserId,
    response: response.response,
    createdAt: response.createdAt,
  }));
  const required = policies.filter((policy) => policy.required);
  return {
    requiredPolicyIds: required.map((policy) => policy.id),
    acceptedRequiredPolicyIds: required
      .filter((policy) => requiredConsentSatisfied(policy, mapped))
      .map((policy) => policy.id),
    outstanding: outstandingConsentActions({
      policies: policies.map((policy) => ({
        id: policy.id,
        required: policy.required,
        currentVersion: policy.currentVersion,
      })),
      responses: mapped,
    }),
  };
}

export async function getOutstandingConsentForParent(parentUserId: string) {
  const children = await storage.getPlayersByParentId(parentUserId);
  const outstanding = [];
  for (const child of children) {
    const team = await storage.getTeam(child.teamId);
    if (!team) continue;
    const state = await getRequiredConsentState(child.id, team.clubId);
    const policies: ClubPolicy[] = await db.select().from(clubPolicies).where(eq(clubPolicies.clubId, team.clubId));
    for (const item of state.outstanding) {
      const policy = policies.find((entry) => entry.id === item.policyId);
      outstanding.push({
        playerId: child.id,
        playerName: child.name,
        clubId: team.clubId,
        policyId: item.policyId,
        title: policy?.title || "Policy",
        required: item.required,
        currentVersion: item.currentVersion,
      });
    }
  }
  return outstanding;
}

export async function getClubConsentOverview(clubId: string, actorUserId: string) {
  await requirePolicyManager(actorUserId, clubId);
  const clubTeams: Team[] = await db.select().from(teams).where(eq(teams.clubId, clubId));
  const teamIds = clubTeams.map((team) => team.id);
  const clubPlayers: Player[] = teamIds.length
    ? ((await db.select().from(players)) as Player[]).filter((player) => teamIds.includes(player.teamId))
    : [];
  const registrations: PlayerRegistration[] = await db.select().from(playerRegistrations).where(eq(playerRegistrations.clubId, clubId));
  const rows = [];
  for (const player of clubPlayers) {
    const state = await getRequiredConsentState(player.id, clubId);
    const registration = registrations.find((entry) => entry.playerId === player.id);
    rows.push({
      playerId: player.id,
      playerName: player.name,
      teamId: player.teamId,
      membershipStatus: registration?.membershipStatus || "full_member",
      outstanding: state.outstanding,
    });
  }
  return rows;
}
