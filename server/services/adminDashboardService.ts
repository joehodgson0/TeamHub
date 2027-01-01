import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import {
  adminExportAudits,
  clubPolicies,
  events,
  feeAssignments,
  fees,
  playerRegistrations,
  players,
  squadNumberAllocations,
  teams,
  type AdminFieldScope,
  type AdminReportType,
  type Event,
  type Fee,
  type FeeAssignment,
  type Player,
  type PlayerRegistration,
  type SquadNumberAllocation,
  type Team,
  type User,
} from "@shared/schema";
import { getCurrentSeason, isSeasonLabel } from "@shared/season";
import { db } from "../db";
import { storage } from "../storage";
import { actorHasClubPermission, canExportClubWelfare, isAssignedCoach, isClubStaff, isClubWideStaff, loadActor, membershipRolesForClub } from "./clubAccess";
import { hasPermission } from "@shared/staff-permissions";
import { getRequiredConsentState } from "./consentService";
import { getRegistrationReadiness } from "./registrationService";
import { listClubMembershipPaymentFailures } from "./membershipPaymentService";
import { exportKitSupplierCsv, listClubKitOrdersForAdmin } from "./kitShopService";

export class AdminDashboardError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "AdminDashboardError";
  }
}

export type AdminDashboardFilters = {
  actorUserId: string;
  clubId?: string;
  teamId?: string;
  programme?: string;
  season?: string;
};

export type AdminExportRequest = AdminDashboardFilters & {
  reportType: AdminReportType;
  fieldScope?: AdminFieldScope;
};

type ResolvedScope = {
  actor: User;
  clubId: string;
  teamId: string | null;
  programme: string | null;
  season: string;
  fieldScope: AdminFieldScope;
  teams: Team[];
  canViewFinance: boolean;
  canViewWelfare: boolean;
  canExport: boolean;
};

const MEDICAL_PLAYER_FIELDS = [
  "doctorName",
  "doctorPhone",
  "doctorAddress",
  "additionalRequirements",
  "declaredLearningDisability",
  "additionalInformation",
  "consentMedical",
  "emergencyContacts",
] as const;

function seasonBounds(season: string): { start: Date; end: Date } {
  const startYear = Number(season.split("/")[0]);
  return {
    start: new Date(startYear, 7, 1),
    end: new Date(startYear + 1, 7, 1),
  };
}

function csvEscape(value: unknown): string {
  const text = value == null ? "" : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function isFinanceOnly(actor: User, clubId: string): boolean {
  const roles = membershipRolesForClub(actor, clubId);
  return hasPermission(roles, "fees.view")
    && !hasPermission(roles, "registrations.view")
    && !isClubStaff(actor, clubId)
    && actor.roles?.includes("admin") !== true;
}

function actorClubIds(actor: User): string[] {
  const ids = new Set<string>();
  if (actor.activeClubId) ids.add(actor.activeClubId);
  if (actor.clubId) ids.add(actor.clubId);
  for (const membership of actor.clubMemberships || []) ids.add(membership.clubId);
  return [...ids];
}

async function resolveScope(
  filters: AdminDashboardFilters,
  requestedScope?: AdminFieldScope,
): Promise<ResolvedScope> {
  const actor = await loadActor(filters.actorUserId);
  if (!actor) throw new AdminDashboardError("Unauthorized", 401);

  const requestedClubId = filters.clubId || actor.activeClubId || actor.clubId;
  if (!requestedClubId) throw new AdminDashboardError("Club scope is required", 400);

  const clubStaff = isClubStaff(actor, requestedClubId);
  const clubWideStaff = isClubWideStaff(actor, requestedClubId) && actorHasClubPermission(actor, requestedClubId, "admin.dashboard");
  const financeOnly = isFinanceOnly(actor, requestedClubId)
    && (actor.clubId === requestedClubId || actor.activeClubId === requestedClubId || actorClubIds(actor).includes(requestedClubId));
  const assignedTeamIds = actor.teamIds || [];
  const coachInClub = actor.roles?.includes("coach") === true;

  if (!clubStaff && !clubWideStaff && !financeOnly && !coachInClub) {
    throw new AdminDashboardError("You cannot view administration records for this club", 403);
  }

  const clubTeams = await storage.getTeamsByClubId(requestedClubId);
  if (clubTeams.length === 0 && !clubStaff && !clubWideStaff && !financeOnly) {
    throw new AdminDashboardError("You cannot view administration records for this club", 403);
  }

  let permittedTeams = clubTeams;
  if (!clubStaff && !clubWideStaff && !financeOnly) {
    permittedTeams = clubTeams.filter((team) => isAssignedCoach(actor, team.id) || assignedTeamIds.includes(team.id));
    if (permittedTeams.length === 0) {
      throw new AdminDashboardError("You cannot view administration records for this club", 403);
    }
  }

  if (filters.teamId) {
    const team = permittedTeams.find((entry) => entry.id === filters.teamId);
    if (!team) throw new AdminDashboardError("You cannot view administration records for this team", 403);
    permittedTeams = [team];
  }

  const programme = filters.programme?.trim() || null;
  if (programme) {
    permittedTeams = permittedTeams.filter((team) => team.programme === programme);
  }

  const season = filters.season || getCurrentSeason();
  if (!isSeasonLabel(season)) throw new AdminDashboardError("Season must use the format 2026/27", 400);

  const canViewFinance = clubStaff || financeOnly || actorHasClubPermission(actor, requestedClubId, "fees.view");
  const canViewWelfare = canExportClubWelfare(actor, requestedClubId);
  if (requestedScope === "welfare" && !canViewWelfare) {
    throw new AdminDashboardError("You cannot view welfare or medical records", 403);
  }
  if (requestedScope === "finance" && !canViewFinance) {
    throw new AdminDashboardError("You cannot view finance administration records", 403);
  }
  let fieldScope: AdminFieldScope = requestedScope || (financeOnly ? "finance" : "general");
  if (financeOnly) fieldScope = "finance";
  if (fieldScope === "finance" && !canViewFinance) {
    throw new AdminDashboardError("You cannot view finance administration records", 403);
  }
  if (fieldScope === "welfare" && !canViewWelfare) {
    throw new AdminDashboardError("You cannot view welfare or medical records", 403);
  }

  return {
    actor,
    clubId: requestedClubId,
    teamId: filters.teamId || null,
    programme,
    season,
    fieldScope,
    teams: permittedTeams,
    canViewFinance,
    canViewWelfare,
    canExport: clubStaff || clubWideStaff || financeOnly || coachInClub,
  };
}

async function loadScopedRecords(scope: ResolvedScope) {
  const teamIds = scope.teams.map((team) => team.id);
  const teamIdSet = new Set(teamIds);
  const clubPlayers: Player[] = teamIds.length
    ? (await db.select().from(players).where(inArray(players.teamId, teamIds)))
    : [];
  const registrations: PlayerRegistration[] = teamIds.length
    ? (await db.select().from(playerRegistrations).where(and(
      eq(playerRegistrations.clubId, scope.clubId),
      inArray(playerRegistrations.teamId, teamIds),
    )))
    : [];
  const allocations: SquadNumberAllocation[] = teamIds.length
    ? (await db.select().from(squadNumberAllocations).where(and(
      eq(squadNumberAllocations.clubId, scope.clubId),
      eq(squadNumberAllocations.season, scope.season),
      inArray(squadNumberAllocations.teamId, teamIds),
    )))
    : [];
  const { start, end } = seasonBounds(scope.season);
  const clubEvents: Event[] = ((await db.select().from(events)) as Event[]).filter((event) => {
    const inClub = event.clubId === scope.clubId || (event.teamId ? teamIdSet.has(event.teamId) : false);
    if (!inClub) return false;
    if (scope.teamId && event.teamId && event.teamId !== scope.teamId) return false;
    if (scope.programme && event.teamId && !teamIdSet.has(event.teamId)) return false;
    return event.startTime >= start && event.startTime < end;
  });
  const clubFees = (await db.select().from(fees).where(eq(fees.clubId, scope.clubId))) as Fee[];
  const feeById = new Map(clubFees.map((fee) => [fee.id, fee]));
  const assignments: FeeAssignment[] = clubFees.length
    ? ((await db.select().from(feeAssignments).where(inArray(feeAssignments.feeId, clubFees.map((fee) => fee.id)))) as FeeAssignment[])
      .filter((assignment) => {
        if (!teamIdSet.has(assignment.teamId) || assignment.status === "cancelled") return false;
        if (assignment.season && assignment.season !== scope.season) return false;
        return true;
      })
    : [];

  const outstandingByPlayer = new Map<string, number>();
  for (const player of clubPlayers) {
    const consent = await getRequiredConsentState(player.id, scope.clubId);
    outstandingByPlayer.set(player.id, consent.outstanding.length);
  }

  const liveRegistrations: PlayerRegistration[] = [];
  for (const registration of registrations) {
    if (registration.membershipStatus !== "trialist") {
      liveRegistrations.push(registration);
      continue;
    }
    const readiness = await getRegistrationReadiness(registration.playerId);
    liveRegistrations.push({
      ...registration,
      registrationStatus: readiness.ready ? "ready" : (registration.registrationStatus === "ready" ? "in_progress" : registration.registrationStatus),
    });
  }

  return {
    players: clubPlayers,
    registrations: liveRegistrations,
    allocations,
    events: clubEvents,
    assignments,
    feeById,
    outstandingByPlayer,
    policies: await db.select().from(clubPolicies).where(eq(clubPolicies.clubId, scope.clubId)),
  };
}

function playerName(player: Player | undefined): string {
  return player?.name || "Unknown player";
}

function teamName(scope: ResolvedScope, teamId: string | null | undefined): string {
  return scope.teams.find((team) => team.id === teamId)?.name || "Club";
}

export async function getAdminDashboard(filters: AdminDashboardFilters) {
  const scope = await resolveScope(filters);
  const records = await loadScopedRecords(scope);
  const registrationByPlayer = new Map(records.registrations.map((row) => [row.playerId, row]));
  const now = Date.now();
  const upcomingEvents = records.events.filter((event) => event.startTime.getTime() > now);
  const pendingSquad = records.allocations.filter((row) => row.status === "requested");
  const feeAmountDuePence = scope.canViewFinance
    ? records.assignments.reduce((sum, row) => sum + row.amountDue, 0)
    : 0;
  const feeAmountPaidPence = scope.canViewFinance
    ? records.assignments.reduce((sum, row) => sum + row.amountPaid, 0)
    : 0;

  const registrationQueue = records.registrations
    .filter((row) => row.membershipStatus === "trialist")
    .map((row) => {
      const player = records.players.find((entry) => entry.id === row.playerId);
      return {
        playerId: row.playerId,
        playerName: playerName(player),
        teamId: row.teamId,
        teamName: teamName(scope, row.teamId),
        registrationStatus: row.registrationStatus,
        href: `/registration/${row.playerId}`,
      };
    });

  const policyQueue = records.players
    .filter((player) => (records.outstandingByPlayer.get(player.id) || 0) > 0)
    .map((player) => ({
      playerId: player.id,
      playerName: player.name,
      teamId: player.teamId,
      teamName: teamName(scope, player.teamId),
      outstandingCount: records.outstandingByPlayer.get(player.id) || 0,
      href: actorHasClubPermission(scope.actor, scope.clubId, "policies.manage")
        ? `/policies?playerId=${encodeURIComponent(player.id)}&clubId=${encodeURIComponent(scope.clubId)}`
        : `/registration/${player.id}`,
    }));

  const squadQueue = pendingSquad.map((row) => ({
    allocationId: row.id,
    playerId: row.playerId,
    playerName: playerName(records.players.find((player) => player.id === row.playerId)),
    teamId: row.teamId,
    teamName: teamName(scope, row.teamId),
    number: row.number,
    season: row.season,
    href: `/squad-numbers?teamId=${encodeURIComponent(row.teamId)}`,
  }));

  const eventQueue = upcomingEvents
    .slice()
    .sort((left, right) => left.startTime.getTime() - right.startTime.getTime())
    .map((event) => ({
      eventId: event.id,
      type: event.type,
      teamId: event.teamId,
      teamName: teamName(scope, event.teamId),
      startTime: event.startTime.toISOString(),
      location: event.location,
      href: `/events?eventId=${encodeURIComponent(event.id)}`,
    }));

  const kitOrders = actorHasClubPermission(scope.actor, scope.clubId, "kit.orders.view")
    ? await listClubKitOrdersForAdmin(scope.clubId, scope.teams.map((team) => team.id))
    : [];
  const kitOrdersPaid = kitOrders.filter((order) => order.paymentStatus === "paid" || order.paymentStatus === "refunded");
  const kitQueue = kitOrders
    .filter((order) => ["pending_payment", "paid", "sent_to_supplier", "ready_for_collection", "dispatched"].includes(order.displayStatus))
    .slice(0, 12)
    .map((order) => ({
      orderId: order.id,
      orderRef: order.orderRef,
      playerName: order.playerName,
      teamName: order.teamName,
      displayStatus: order.displayStatus,
      totalPence: order.totalPence,
      href: `/kit-orders?orderId=${encodeURIComponent(order.id)}`,
    }));

  const financeOnlyQueues = isFinanceOnly(scope.actor, scope.clubId);
  const feeQueue = scope.canViewFinance
    ? records.assignments
      .filter((row) => row.amountDue - row.amountPaid > 0)
      .map((row) => ({
        assignmentId: row.id,
        playerId: row.playerId,
        playerName: playerName(records.players.find((player) => player.id === row.playerId)),
        teamId: row.teamId,
        teamName: teamName(scope, row.teamId),
        outstandingPence: row.amountDue - row.amountPaid,
        status: row.status,
        href: `/fees?assignmentId=${encodeURIComponent(row.id)}&playerId=${encodeURIComponent(row.playerId)}`,
      }))
    : [];

  const permittedTeams = (await storage.getTeamsByClubId(scope.clubId))
    .filter((team) => isClubWideStaff(scope.actor, scope.clubId) || scope.actor.roles?.includes("finance")
      || (scope.actor.teamIds || []).includes(team.id));

  return {
    filters: {
      clubId: scope.clubId,
      teamId: scope.teamId,
      programme: scope.programme,
      season: scope.season,
    },
    fieldScope: scope.fieldScope,
    permissions: {
      canViewFinance: scope.canViewFinance,
      canViewWelfare: scope.canViewWelfare,
      canExport: scope.canExport,
    },
    options: {
      teams: permittedTeams.map((team) => ({ id: team.id, name: team.name, programme: team.programme || null })),
      programmes: [...new Set(permittedTeams.map((team) => team.programme).filter((value): value is string => Boolean(value)))],
    },
    totals: {
      members: records.players.length,
      activeTeams: scope.teams.length,
      trialists: records.registrations.filter((row) => row.membershipStatus === "trialist").length,
      fullMembers: records.registrations.filter((row) => row.membershipStatus === "full_member").length,
      readyForPromotion: records.registrations.filter((row) => row.membershipStatus === "trialist" && row.registrationStatus === "ready").length,
      outstandingPolicyReacceptances: [...records.outstandingByPlayer.values()].filter((count) => count > 0).length,
      pendingSquadNumberRequests: pendingSquad.length,
      upcomingEvents: upcomingEvents.length,
      feeAmountDuePence,
      feeAmountPaidPence,
      feeOutstandingPence: feeAmountDuePence - feeAmountPaidPence,
      kitOrdersPaid: kitOrdersPaid.filter((order) => order.paymentStatus === "paid").length,
      kitOrdersAwaitingFulfilment: kitOrders.filter((order) => order.paymentStatus === "paid" && order.fulfilmentStatus !== "completed" && order.fulfilmentStatus !== "cancelled").length,
      kitAmountPaidPence: kitOrders.filter((order) => order.paymentStatus === "paid").reduce((sum, order) => sum + order.amountPaidPence, 0),
    },
    queues: {
      registrations: financeOnlyQueues ? [] : registrationQueue,
      policies: financeOnlyQueues ? [] : policyQueue,
      squadNumbers: financeOnlyQueues ? [] : squadQueue,
      events: financeOnlyQueues ? [] : eventQueue,
      fees: feeQueue,
      membershipPaymentFailures: scope.canViewFinance
        ? await listClubMembershipPaymentFailures(scope.clubId)
        : [],
      kitOrders: kitQueue,
    },
    generatedAt: new Date().toISOString(),
  };
}

function metadataLines(scope: ResolvedScope, reportType: AdminReportType, rowCount: number, generatedAt: string): string[] {
  return [
    `# report: ${reportType}`,
    `# generatedAt: ${generatedAt}`,
    `# clubId: ${scope.clubId}`,
    `# teamId: ${scope.teamId || ""}`,
    `# programme: ${scope.programme || ""}`,
    `# season: ${scope.season}`,
    `# fieldScope: ${scope.fieldScope}`,
    `# rowCount: ${rowCount}`,
  ];
}

function memberExportRows(scope: ResolvedScope, records: Awaited<ReturnType<typeof loadScopedRecords>>): { headers: string[]; rows: string[][] } {
  if (scope.fieldScope === "finance") {
    const outstandingByPlayer = new Map<string, number>();
    for (const assignment of records.assignments) {
      outstandingByPlayer.set(
        assignment.playerId,
        (outstandingByPlayer.get(assignment.playerId) || 0) + (assignment.amountDue - assignment.amountPaid),
      );
    }
    return {
      headers: ["playerId", "playerName", "teamName", "outstandingPence"],
      rows: records.players.map((player) => [
        player.id,
        player.name,
        teamName(scope, player.teamId),
        String(outstandingByPlayer.get(player.id) || 0),
      ]),
    };
  }

  const headers = ["playerId", "playerName", "teamName", "programme", "membershipStatus", "registrationStatus"];
  if (scope.fieldScope === "welfare") {
    headers.push(...MEDICAL_PLAYER_FIELDS);
  }
  return {
    headers,
    rows: records.players.map((player) => {
      const registration = records.registrations.find((row) => row.playerId === player.id);
      const team = scope.teams.find((entry) => entry.id === player.teamId);
      const row = [
        player.id,
        player.name,
        team?.name || "",
        team?.programme || "",
        registration?.membershipStatus || "",
        registration?.registrationStatus || "",
      ];
      if (scope.fieldScope === "welfare") {
        row.push(
          player.doctorName || "",
          player.doctorPhone || "",
          player.doctorAddress || "",
          player.additionalRequirements || "",
          player.declaredLearningDisability || "",
          player.additionalInformation || "",
          player.consentMedical || "",
          player.emergencyContacts ? JSON.stringify(player.emergencyContacts) : "",
        );
      }
      return row;
    }),
  };
}

export async function exportAdminReport(request: AdminExportRequest) {
  const scope = await resolveScope(request, request.fieldScope);
  if (!scope.canExport) throw new AdminDashboardError("You cannot export administration records", 403);
  if (request.reportType === "fees" && !scope.canViewFinance) {
    throw new AdminDashboardError("You cannot export finance records", 403);
  }
  if (request.reportType === "kit_orders") {
    if (!actorHasClubPermission(scope.actor, scope.clubId, "kit.export")) {
      throw new AdminDashboardError("You cannot export kit supplier orders", 403);
    }
    return exportKitSupplierCsv({
      actorUserId: scope.actor.id,
      clubId: scope.clubId,
      teamId: scope.teamId || undefined,
    });
  }
  if (scope.fieldScope === "welfare" && request.reportType !== "members" && request.reportType !== "registrations") {
    throw new AdminDashboardError("Welfare exports are limited to membership records", 403);
  }

  const records = await loadScopedRecords(scope);
  let headers: string[] = [];
  let rows: string[][] = [];

  if (request.reportType === "members") {
    ({ headers, rows } = memberExportRows(scope, records));
  } else if (request.reportType === "registrations") {
    headers = ["playerId", "playerName", "teamName", "membershipStatus", "registrationStatus", "outstandingConsentCount"];
    rows = records.registrations.map((registration) => {
      const player = records.players.find((entry) => entry.id === registration.playerId);
      return [
        registration.playerId,
        playerName(player),
        teamName(scope, registration.teamId),
        registration.membershipStatus,
        registration.registrationStatus,
        String(records.outstandingByPlayer.get(registration.playerId) || 0),
      ];
    });
  } else if (request.reportType === "squad_numbers") {
    headers = ["allocationId", "playerName", "teamName", "season", "number", "status"];
    rows = records.allocations.map((allocation) => [
      allocation.id,
      playerName(records.players.find((player) => player.id === allocation.playerId)),
      teamName(scope, allocation.teamId),
      allocation.season,
      String(allocation.number),
      allocation.status,
    ]);
  } else {
    headers = ["assignmentId", "playerName", "teamName", "feeName", "amountDuePence", "amountPaidPence", "outstandingPence", "status", "season"];
    rows = records.assignments.map((assignment) => [
      assignment.id,
      playerName(records.players.find((player) => player.id === assignment.playerId)),
      teamName(scope, assignment.teamId),
      records.feeById.get(assignment.feeId)?.name || "",
      String(assignment.amountDue),
      String(assignment.amountPaid),
      String(assignment.amountDue - assignment.amountPaid),
      assignment.status,
      assignment.season || scope.season,
    ]);
  }

  const generatedAt = new Date().toISOString();
  const csv = [
    ...metadataLines(scope, request.reportType, rows.length, generatedAt),
    headers.map(csvEscape).join(","),
    ...rows.map((row) => row.map(csvEscape).join(",")),
  ].join("\n");

  const auditId = `aex_${randomUUID()}`;
  await db.insert(adminExportAudits).values({
    id: auditId,
    actorUserId: scope.actor.id,
    clubId: scope.clubId,
    reportType: request.reportType,
    fieldScope: scope.fieldScope,
    filters: {
      clubId: scope.clubId,
      teamId: scope.teamId,
      programme: scope.programme,
      season: scope.season,
    },
    rowCount: rows.length,
  });

  return {
    csv,
    rowCount: rows.length,
    auditId,
    generatedAt,
    filename: `${request.reportType}-${scope.season.replace("/", "-")}-${generatedAt.slice(0, 10)}.csv`,
  };
}
