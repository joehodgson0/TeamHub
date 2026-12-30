import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  clubs,
  squadNumberAllocations,
  squadNumberHistory,
  type SquadNumberAllocation,
  type SquadNumberStatus,
} from "@shared/schema";
import { getCurrentSeason, isSeasonLabel } from "@shared/season";
import {
  DEFAULT_SQUAD_NUMBER_MAX,
  DEFAULT_SQUAD_NUMBER_MIN,
  isActiveSquadNumberStatus,
  isSquadNumberInRange,
  listAvailableSquadNumbers,
} from "@shared/squad-number-rules";
import { actorHasClubPermission, canPromoteTeam, isClubStaff, isClubWideStaff, loadActor } from "./clubAccess";

export class SquadNumberError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "SquadNumberError";
  }
}

export type SquadNumberBoard = {
  teamId: string;
  clubId: string;
  teamName: string;
  season: string;
  min: number;
  max: number;
  availableNumbers: number[];
  canManage: boolean;
  children: Array<{
    playerId: string;
    playerName: string;
    allocation: SquadNumberAllocation | null;
  }>;
  allocations: Array<SquadNumberAllocation & { playerName: string | null }>;
  history: Array<typeof squadNumberHistory.$inferSelect>;
  occupiedNumbers: Array<{ number: number; status: string }>;
  teamPlayers: Array<{ id: string; name: string }>;
};

function uniqueViolationConstraint(error: unknown): string | null {
  let current: any = error;
  while (current) {
    if (current.code === "23505") {
      return String(current.constraint || current.constraint_name || current.detail || "");
    }
    current = current.cause;
  }
  return null;
}

function squadNumberConflictError(error: unknown): SquadNumberError | null {
  const constraint = uniqueViolationConstraint(error);
  if (constraint == null) return null;
  const normalised = constraint.toLowerCase();
  if (normalised.includes("active_player") || normalised.includes("player_id")) {
    return new SquadNumberError("This child already has an active squad-number allocation for this team and season", 409);
  }
  return new SquadNumberError("That squad number is already taken for this team and season", 409);
}

function resolveSeason(season?: string): string {
  if (!season) return getCurrentSeason();
  if (!isSeasonLabel(season)) {
    throw new SquadNumberError("Season must look like 2026/27", 400);
  }
  return season;
}

function nextSeasonLabel(season: string): string {
  const startYear = Number(season.slice(0, 4)) + 1;
  return `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}`;
}

async function loadTeamClub(teamId: string) {
  const team = await storage.getTeam(teamId);
  if (!team) throw new SquadNumberError("Team not found", 404);
  const [club] = await db.select().from(clubs).where(eq(clubs.id, team.clubId)).limit(1);
  if (!club) throw new SquadNumberError("Club not found", 404);
  return { team, club };
}

async function actorCanManageTeam(actorUserId: string, teamId: string, clubId: string) {
  if (await canPromoteTeam(actorUserId, teamId, clubId)) return true;
  const actor = await loadActor(actorUserId);
  return isClubWideStaff(actor, clubId) && actorHasClubPermission(actor, clubId, "squad.manage");
}

async function actorCanViewTeam(actorUserId: string, teamId: string, clubId: string) {
  if (await actorCanManageTeam(actorUserId, teamId, clubId)) return true;
  const children = await storage.getPlayersByParentId(actorUserId);
  return children.some((child) => child.teamId === teamId);
}

async function requireManage(actorUserId: string, teamId: string, clubId: string) {
  if (!(await actorCanManageTeam(actorUserId, teamId, clubId))) {
    throw new SquadNumberError("You cannot manage squad numbers for this team", 403);
  }
}

async function writeHistory(input: {
  allocation: SquadNumberAllocation;
  actorUserId: string;
  fromNumber?: number | null;
  toNumber?: number | null;
  fromStatus?: string | null;
  toStatus: string;
}) {
  await db.insert(squadNumberHistory).values({
    id: `snh_${randomUUID()}`,
    allocationId: input.allocation.id,
    clubId: input.allocation.clubId,
    teamId: input.allocation.teamId,
    playerId: input.allocation.playerId,
    season: input.allocation.season,
    fromNumber: input.fromNumber ?? null,
    toNumber: input.toNumber ?? input.allocation.number,
    fromStatus: input.fromStatus ?? null,
    toStatus: input.toStatus,
    actorUserId: input.actorUserId,
  });
}

async function activeAllocations(teamId: string, season: string) {
  return db
    .select()
    .from(squadNumberAllocations)
    .where(and(
      eq(squadNumberAllocations.teamId, teamId),
      eq(squadNumberAllocations.season, season),
      inArray(squadNumberAllocations.status, ["requested", "reserved", "approved"]),
    ));
}

async function insertAllocation(values: typeof squadNumberAllocations.$inferInsert) {
  try {
    const [created] = await db.insert(squadNumberAllocations).values(values).returning();
    return created;
  } catch (error) {
    const conflict = squadNumberConflictError(error);
    if (conflict) throw conflict;
    throw error;
  }
}

export async function getSquadNumberBoard(input: {
  actorUserId: string;
  teamId: string;
  season?: string;
}): Promise<SquadNumberBoard> {
  const season = resolveSeason(input.season);
  const { team, club } = await loadTeamClub(input.teamId);
  if (!(await actorCanViewTeam(input.actorUserId, team.id, club.id))) {
    throw new SquadNumberError("You cannot view squad numbers for this team", 403);
  }

  const canManage = await actorCanManageTeam(input.actorUserId, team.id, club.id);
  const min = club.squadNumberMin ?? DEFAULT_SQUAD_NUMBER_MIN;
  const max = club.squadNumberMax ?? DEFAULT_SQUAD_NUMBER_MAX;
  const active = await activeAllocations(team.id, season);
  const availableNumbers = listAvailableSquadNumbers({
    min,
    max,
    takenNumbers: active.map((row: SquadNumberAllocation) => row.number),
  });

  const parentChildren = (await storage.getPlayersByParentId(input.actorUserId))
    .filter((child) => child.teamId === team.id);
  const children = parentChildren.map((child) => ({
    playerId: child.id,
    playerName: child.name,
    allocation: active.find((row: SquadNumberAllocation) => row.playerId === child.id) ?? null,
  }));

  let allocations: Array<SquadNumberAllocation & { playerName: string | null }> = [];
  let history: Array<typeof squadNumberHistory.$inferSelect> = [];
  let teamPlayers: Array<{ id: string; name: string }> = [];
  if (canManage) {
    const roster = await storage.getPlayersByTeamId(team.id);
    teamPlayers = roster.map((player) => ({ id: player.id, name: player.name }));
    const names = new Map(roster.map((player) => [player.id, player.name]));
    const rows = await db
      .select()
      .from(squadNumberAllocations)
      .where(and(eq(squadNumberAllocations.teamId, team.id), eq(squadNumberAllocations.season, season)))
      .orderBy(desc(squadNumberAllocations.updatedAt));
    allocations = rows.map((row: SquadNumberAllocation) => ({
      ...row,
      playerName: row.playerId ? names.get(row.playerId) ?? null : null,
    }));
    history = await db
      .select()
      .from(squadNumberHistory)
      .where(and(eq(squadNumberHistory.teamId, team.id), eq(squadNumberHistory.season, season)))
      .orderBy(desc(squadNumberHistory.createdAt));
  }

  return {
    teamId: team.id,
    clubId: club.id,
    teamName: team.name,
    season,
    min,
    max,
    availableNumbers,
    canManage,
    children,
    allocations,
    history,
    occupiedNumbers: active.map((row: SquadNumberAllocation) => ({ number: row.number, status: row.status })),
    teamPlayers,
  };
}

export async function listSquadNumberTeamsForActor(actorUserId: string) {
  const actor = await loadActor(actorUserId);
  if (!actor) throw new SquadNumberError("Unauthorized", 401);

  const teamIds = new Set<string>();
  if (actor.roles?.includes("coach")) {
    for (const teamId of actor.teamIds || []) teamIds.add(teamId);
  }
  const children = await storage.getPlayersByParentId(actorUserId);
  for (const child of children) teamIds.add(child.teamId);

  const clubId = actor.activeClubId || actor.clubId;
  if (clubId && (isClubStaff(actor, clubId) || (isClubWideStaff(actor, clubId) && actorHasClubPermission(actor, clubId, "squad.view")))) {
    const clubTeams = await storage.getTeamsByClubId(clubId);
    for (const team of clubTeams) teamIds.add(team.id);
  }

  const teams = [];
  for (const teamId of teamIds) {
    const team = await storage.getTeam(teamId);
    if (team) teams.push({ id: team.id, name: team.name, clubId: team.clubId, ageGroup: team.ageGroup });
  }
  return teams;
}

export async function requestSquadNumber(input: {
  actorUserId: string;
  playerId: string;
  number: number;
  season?: string;
}): Promise<SquadNumberAllocation> {
  const season = resolveSeason(input.season);
  const player = await storage.getPlayer(input.playerId);
  if (!player) throw new SquadNumberError("Player not found", 404);
  if (!(await storage.isPlayerGuardian(player.id, input.actorUserId))) {
    throw new SquadNumberError("You can only request a squad number for your own child", 403);
  }

  const { team, club } = await loadTeamClub(player.teamId);
  const { assertPlayerFeatureAccess } = await import("./membershipEntitlementService");
  try {
    await assertPlayerFeatureAccess({
      actorUserId: input.actorUserId,
      playerId: player.id,
      clubId: club.id,
      feature: "squad_numbers",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "This child's membership does not include that benefit";
    throw new SquadNumberError(message, 403);
  }
  const min = club.squadNumberMin ?? DEFAULT_SQUAD_NUMBER_MIN;
  const max = club.squadNumberMax ?? DEFAULT_SQUAD_NUMBER_MAX;
  if (!isSquadNumberInRange(input.number, min, max)) {
    throw new SquadNumberError(`Choose a number between ${min} and ${max}`, 400);
  }

  const created = await insertAllocation({
    id: `sna_${randomUUID()}`,
    clubId: club.id,
    teamId: team.id,
    playerId: player.id,
    season,
    number: input.number,
    status: "requested",
    requestedBy: input.actorUserId,
  });
  await writeHistory({
    allocation: created,
    actorUserId: input.actorUserId,
    toNumber: created.number,
    toStatus: created.status,
  });
  return created;
}

export async function reserveSquadNumber(input: {
  actorUserId: string;
  teamId: string;
  number: number;
  playerId?: string | null;
  season?: string;
  notes?: string;
}): Promise<SquadNumberAllocation> {
  const season = resolveSeason(input.season);
  const { team, club } = await loadTeamClub(input.teamId);
  await requireManage(input.actorUserId, team.id, club.id);

  const min = club.squadNumberMin ?? DEFAULT_SQUAD_NUMBER_MIN;
  const max = club.squadNumberMax ?? DEFAULT_SQUAD_NUMBER_MAX;
  if (!isSquadNumberInRange(input.number, min, max)) {
    throw new SquadNumberError(`Choose a number between ${min} and ${max}`, 400);
  }

  let playerId: string | null = input.playerId || null;
  if (playerId) {
    const player = await storage.getPlayer(playerId);
    if (!player || player.teamId !== team.id) {
      throw new SquadNumberError("That player is not on this team", 400);
    }
  }

  const created = await insertAllocation({
    id: `sna_${randomUUID()}`,
    clubId: club.id,
    teamId: team.id,
    playerId,
    season,
    number: input.number,
    status: "reserved",
    requestedBy: input.actorUserId,
    reviewedBy: input.actorUserId,
    notes: input.notes,
  });
  await writeHistory({
    allocation: created,
    actorUserId: input.actorUserId,
    toNumber: created.number,
    toStatus: created.status,
  });
  return created;
}

async function loadAllocation(allocationId: string) {
  const [allocation] = await db
    .select()
    .from(squadNumberAllocations)
    .where(eq(squadNumberAllocations.id, allocationId))
    .limit(1);
  if (!allocation) throw new SquadNumberError("Squad number record not found", 404);
  return allocation;
}

export async function assignReservedSquadNumber(input: {
  actorUserId: string;
  allocationId: string;
  playerId: string;
}): Promise<SquadNumberAllocation> {
  const allocation = await loadAllocation(input.allocationId);
  await requireManage(input.actorUserId, allocation.teamId, allocation.clubId);
  if (allocation.status !== "reserved") {
    throw new SquadNumberError("Only a reserved squad number can be assigned to a child", 409);
  }
  const player = await storage.getPlayer(input.playerId);
  if (!player || player.teamId !== allocation.teamId) {
    throw new SquadNumberError("That player is not on this team", 400);
  }
  const active = await activeAllocations(allocation.teamId, allocation.season);
  if (active.some((row: SquadNumberAllocation) => row.playerId === player.id && row.id !== allocation.id)) {
    throw new SquadNumberError("This child already has an active squad-number allocation for this team and season", 409);
  }

  try {
    const [updated] = await db
      .update(squadNumberAllocations)
      .set({
        playerId: player.id,
        reviewedBy: input.actorUserId,
        updatedAt: new Date(),
      })
      .where(eq(squadNumberAllocations.id, allocation.id))
      .returning();
    await writeHistory({
      allocation: updated,
      actorUserId: input.actorUserId,
      fromNumber: allocation.number,
      toNumber: updated.number,
      fromStatus: allocation.status,
      toStatus: updated.status,
    });
    return updated;
  } catch (error) {
    const conflict = squadNumberConflictError(error);
    if (conflict) throw conflict;
    throw error;
  }
}

export async function approveSquadNumberRequest(input: {
  actorUserId: string;
  allocationId: string;
}): Promise<SquadNumberAllocation> {
  const allocation = await loadAllocation(input.allocationId);
  await requireManage(input.actorUserId, allocation.teamId, allocation.clubId);
  if (allocation.status !== "requested" && allocation.status !== "reserved") {
    throw new SquadNumberError("Only a pending request or reservation can be approved", 409);
  }
  if (!allocation.playerId) {
    throw new SquadNumberError("Assign a player before approving this reservation", 400);
  }

  const [updated] = await db
    .update(squadNumberAllocations)
    .set({
      status: "approved",
      reviewedBy: input.actorUserId,
      updatedAt: new Date(),
    })
    .where(eq(squadNumberAllocations.id, allocation.id))
    .returning();
  await writeHistory({
    allocation: updated,
    actorUserId: input.actorUserId,
    fromNumber: allocation.number,
    toNumber: updated.number,
    fromStatus: allocation.status,
    toStatus: updated.status,
  });
  return updated;
}

export async function rejectSquadNumberRequest(input: {
  actorUserId: string;
  allocationId: string;
}): Promise<SquadNumberAllocation> {
  const allocation = await loadAllocation(input.allocationId);
  await requireManage(input.actorUserId, allocation.teamId, allocation.clubId);
  if (allocation.status !== "requested") {
    throw new SquadNumberError("Only a pending request can be rejected", 409);
  }
  const [updated] = await db
    .update(squadNumberAllocations)
    .set({
      status: "rejected",
      reviewedBy: input.actorUserId,
      updatedAt: new Date(),
    })
    .where(eq(squadNumberAllocations.id, allocation.id))
    .returning();
  await writeHistory({
    allocation: updated,
    actorUserId: input.actorUserId,
    fromNumber: allocation.number,
    toNumber: updated.number,
    fromStatus: allocation.status,
    toStatus: updated.status,
  });
  return updated;
}

export async function amendSquadNumber(input: {
  actorUserId: string;
  allocationId: string;
  number: number;
}): Promise<SquadNumberAllocation> {
  const allocation = await loadAllocation(input.allocationId);
  await requireManage(input.actorUserId, allocation.teamId, allocation.clubId);
  if (!isActiveSquadNumberStatus(allocation.status)) {
    throw new SquadNumberError("Only an active squad number can be amended", 409);
  }

  const { club } = await loadTeamClub(allocation.teamId);
  const min = club.squadNumberMin ?? DEFAULT_SQUAD_NUMBER_MIN;
  const max = club.squadNumberMax ?? DEFAULT_SQUAD_NUMBER_MAX;
  if (!isSquadNumberInRange(input.number, min, max)) {
    throw new SquadNumberError(`Choose a number between ${min} and ${max}`, 400);
  }

  try {
    const [updated] = await db
      .update(squadNumberAllocations)
      .set({
        number: input.number,
        reviewedBy: input.actorUserId,
        updatedAt: new Date(),
      })
      .where(eq(squadNumberAllocations.id, allocation.id))
      .returning();
    await writeHistory({
      allocation: updated,
      actorUserId: input.actorUserId,
      fromNumber: allocation.number,
      toNumber: updated.number,
      fromStatus: allocation.status,
      toStatus: updated.status,
    });
    return updated;
  } catch (error) {
    const conflict = squadNumberConflictError(error);
    if (conflict) throw conflict;
    throw error;
  }
}

export async function releaseSquadNumber(input: {
  actorUserId: string;
  allocationId: string;
}): Promise<SquadNumberAllocation> {
  const allocation = await loadAllocation(input.allocationId);
  await requireManage(input.actorUserId, allocation.teamId, allocation.clubId);
  if (!isActiveSquadNumberStatus(allocation.status)) {
    throw new SquadNumberError("That squad number is already released", 409);
  }
  const [updated] = await db
    .update(squadNumberAllocations)
    .set({
      status: "released",
      reviewedBy: input.actorUserId,
      updatedAt: new Date(),
    })
    .where(eq(squadNumberAllocations.id, allocation.id))
    .returning();
  await writeHistory({
    allocation: updated,
    actorUserId: input.actorUserId,
    fromNumber: allocation.number,
    toNumber: updated.number,
    fromStatus: allocation.status,
    toStatus: updated.status,
  });
  return updated;
}

export async function carryOverSquadNumber(input: {
  actorUserId: string;
  allocationId: string;
  season?: string;
}): Promise<SquadNumberAllocation> {
  const allocation = await loadAllocation(input.allocationId);
  await requireManage(input.actorUserId, allocation.teamId, allocation.clubId);
  if (allocation.status !== "approved" || !allocation.playerId) {
    throw new SquadNumberError("Only an approved player number can be carried over", 409);
  }
  const season = resolveSeason(input.season || nextSeasonLabel(allocation.season));
  if (season === allocation.season) {
    throw new SquadNumberError("Carry-over must target a different season", 400);
  }

  const created = await insertAllocation({
    id: `sna_${randomUUID()}`,
    clubId: allocation.clubId,
    teamId: allocation.teamId,
    playerId: allocation.playerId,
    season,
    number: allocation.number,
    status: "approved",
    requestedBy: input.actorUserId,
    reviewedBy: input.actorUserId,
    notes: `Carried over from ${allocation.season}`,
  });
  await writeHistory({
    allocation: created,
    actorUserId: input.actorUserId,
    toNumber: created.number,
    toStatus: created.status,
  });
  return created;
}

export async function updateSquadNumberRange(input: {
  actorUserId: string;
  clubId: string;
  min: number;
  max: number;
}) {
  const actor = await loadActor(input.actorUserId);
  if (!isClubStaff(actor, input.clubId)) {
    throw new SquadNumberError("Only club managers can change the squad-number range", 403);
  }
  if (!Number.isInteger(input.min) || !Number.isInteger(input.max) || input.min < 1 || input.max < input.min) {
    throw new SquadNumberError("Enter a valid squad-number range", 400);
  }
  const [club] = await db
    .update(clubs)
    .set({ squadNumberMin: input.min, squadNumberMax: input.max })
    .where(eq(clubs.id, input.clubId))
    .returning();
  if (!club) throw new SquadNumberError("Club not found", 404);
  return { min: club.squadNumberMin, max: club.squadNumberMax };
}

export async function getSquadNumberRange(clubId: string) {
  const [club] = await db.select().from(clubs).where(eq(clubs.id, clubId)).limit(1);
  if (!club) throw new SquadNumberError("Club not found", 404);
  return {
    min: club.squadNumberMin ?? DEFAULT_SQUAD_NUMBER_MIN,
    max: club.squadNumberMax ?? DEFAULT_SQUAD_NUMBER_MAX,
  };
}
