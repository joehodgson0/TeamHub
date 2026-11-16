import { randomUUID } from "node:crypto";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import {
  clubMemberships,
  feeAssignments,
  feePlans,
  fees,
  memberFeeAssignments,
  playerGuardians,
  players,
  teams,
  users,
  type CreateFeePlan,
  type FeePlanAudience,
} from "@shared/schema";
import { db } from "../db";

function validateDueDates(plan: CreateFeePlan): string[] {
  const dates = [...new Set(plan.dueDates)].sort();
  if (dates.length !== plan.dueDates.length) throw new Error("DUPLICATE_DUE_DATE");
  if (dates.some((date) => Number.isNaN(Date.parse(`${date}T00:00:00.000Z`)))) {
    throw new Error("INVALID_DUE_DATE");
  }
  if (plan.frequency === "once" && dates.length !== 1) throw new Error("ONCE_REQUIRES_ONE_DATE");
  if (plan.frequency === "weekly") {
    for (let index = 1; index < dates.length; index += 1) {
      const days = (Date.parse(`${dates[index]}T00:00:00.000Z`) - Date.parse(`${dates[index - 1]}T00:00:00.000Z`)) / 86400000;
      if (days !== 7) throw new Error("WEEKLY_DATES_MUST_BE_SEVEN_DAYS_APART");
    }
  }
  if (plan.frequency === "monthly") {
    for (let index = 1; index < dates.length; index += 1) {
      const previous = new Date(`${dates[index - 1]}T00:00:00.000Z`);
      const current = new Date(`${dates[index]}T00:00:00.000Z`);
      const nextMonth = previous.getUTCMonth() === 11 ? 0 : previous.getUTCMonth() + 1;
      const nextYear = previous.getUTCFullYear() + (previous.getUTCMonth() === 11 ? 1 : 0);
      const expectedDay = Math.min(previous.getUTCDate(), new Date(Date.UTC(nextYear, nextMonth + 1, 0)).getUTCDate());
      if (current.getUTCDate() !== expectedDay ||
          current.getUTCMonth() !== nextMonth ||
          current.getUTCFullYear() !== nextYear) {
        throw new Error("MONTHLY_DATES_MUST_USE_THE_SAME_DAY");
      }
    }
  }
  return dates;
}

export async function createClubFeePlan(input: {
  clubId: string;
  createdBy: string;
  plan: CreateFeePlan;
}) {
  const dueDates = validateDueDates(input.plan);
  return db.transaction(async (tx) => {
    const clubTeams = await tx.select().from(teams).where(eq(teams.clubId, input.clubId));
    const teamIds = new Set(clubTeams.map((team) => team.id));
    const requestedTeams = input.plan.targetType === "teams"
      ? input.plan.targetIds.filter((id) => teamIds.has(id))
      : [];
    if (input.plan.targetType === "teams" && requestedTeams.length !== input.plan.targetIds.length) {
      throw new Error("TARGET_TEAM_OUTSIDE_CLUB");
    }

    const isCoachPlan = input.plan.audience === "coach";
    let playerTargets: Array<{ id: string; teamId: string; parentId: string }> = [];
    let coachTargets: Array<{ userId: string }> = [];
    if (isCoachPlan) {
      if (input.plan.targetType === "teams") throw new Error("COACH_PLAN_CANNOT_TARGET_TEAMS");
      const memberships = await tx.select().from(clubMemberships).where(eq(clubMemberships.clubId, input.clubId));
      coachTargets = memberships
        .filter((membership) => membership.roles.includes("coach"))
        .filter((membership) => input.plan.targetType !== "people" || input.plan.targetIds.includes(membership.userId))
        .map((membership) => ({ userId: membership.userId }));
      if (input.plan.targetType === "people" && coachTargets.length !== input.plan.targetIds.length) {
        throw new Error("TARGET_COACH_OUTSIDE_CLUB");
      }
    } else {
      const rows = await tx
        .select({ player: players, team: teams })
        .from(players)
        .innerJoin(teams, eq(teams.id, players.teamId))
        .where(eq(teams.clubId, input.clubId));
      playerTargets = rows
        .filter(({ team }) => input.plan.audience !== "midweek" || team.midWeekTraining)
        .filter(({ team }) => input.plan.targetType !== "teams" || requestedTeams.includes(team.id))
        .filter(({ player }) => input.plan.targetType !== "people" || input.plan.targetIds.includes(player.id))
        .map(({ player }) => ({ id: player.id, teamId: player.teamId, parentId: player.parentId }));
      if (input.plan.targetType === "people" && playerTargets.length !== input.plan.targetIds.length) {
        throw new Error("TARGET_PLAYER_OUTSIDE_CLUB");
      }
    }
    if (playerTargets.length === 0 && coachTargets.length === 0) throw new Error("NO_FEE_RECIPIENTS");

    const [createdPlan] = await tx
      .insert(feePlans)
      .values({
        id: `plan_${randomUUID()}`,
        clubId: input.clubId,
        name: input.plan.name.trim(),
        description: input.plan.description?.trim() || null,
        audience: input.plan.audience,
        frequency: input.plan.frequency,
        amount: input.plan.amount,
        currency: "gbp",
        dueDates,
        targetType: input.plan.targetType,
        targetIds: input.plan.targetIds,
        createdBy: input.createdBy,
      })
      .returning();

    for (const dueDate of dueDates) {
      const [fee] = await tx
        .insert(fees)
        .values({
          id: `fee_${randomUUID()}`,
          clubId: input.clubId,
          feePlanId: createdPlan.id,
          audience: input.plan.audience,
          name: createdPlan.name,
          description: createdPlan.description,
          amount: input.plan.amount,
          currency: "gbp",
          dueDate: new Date(`${dueDate}T00:00:00.000Z`),
          category: input.plan.audience === "parent" ? "subscription" : "other",
          isRecurring: dueDates.length > 1,
          createdBy: input.createdBy,
        })
        .returning();

      if (playerTargets.length > 0) {
        await tx.insert(feeAssignments).values(playerTargets.map((player) => ({
          id: `fa_${randomUUID()}`,
          feeId: fee.id,
          playerId: player.id,
          teamId: player.teamId,
          amountDue: input.plan.amount,
          amountPaid: 0,
          status: "pending",
        })));
      }
      if (coachTargets.length > 0) {
        await tx.insert(memberFeeAssignments).values(coachTargets.map((coach) => ({
          id: `mfa_${randomUUID()}`,
          feeId: fee.id,
          clubId: input.clubId,
          userId: coach.userId,
          amountDue: input.plan.amount,
          amountPaid: 0,
          status: "pending",
        })));
      }
    }
    return createdPlan;
  });
}

export async function getClubFeePlans(clubId: string) {
  return db.select().from(feePlans).where(eq(feePlans.clubId, clubId));
}

export async function deactivateClubFeePlan(clubId: string, planId: string) {
  return db.transaction(async (tx) => {
    const [plan] = await tx.select().from(feePlans).where(and(
      eq(feePlans.id, planId),
      eq(feePlans.clubId, clubId),
    ));
    if (!plan) throw new Error("FEE_PLAN_NOT_FOUND");
    if (!plan.active) return { plan, cancelledAssignments: 0 };

    const [updatedPlan] = await tx.update(feePlans)
      .set({ active: false, updatedAt: new Date() })
      .where(and(eq(feePlans.id, planId), eq(feePlans.clubId, clubId)))
      .returning();
    const feeRows = await tx.select({ id: fees.id }).from(fees).where(and(
      eq(fees.clubId, clubId),
      eq(fees.feePlanId, planId),
    ));
    const feeIds = feeRows.map((fee) => fee.id);
    if (feeIds.length === 0) return { plan: updatedPlan, cancelledAssignments: 0 };

    const playersCancelled = await tx.update(feeAssignments)
      .set({ status: "cancelled" })
      .where(and(
        inArray(feeAssignments.feeId, feeIds),
        eq(feeAssignments.amountPaid, 0),
        notInArray(feeAssignments.status, ["paid", "cancelled"]),
      ))
      .returning({ id: feeAssignments.id });
    const membersCancelled = await tx.update(memberFeeAssignments)
      .set({ status: "cancelled" })
      .where(and(
        inArray(memberFeeAssignments.feeId, feeIds),
        eq(memberFeeAssignments.amountPaid, 0),
        notInArray(memberFeeAssignments.status, ["paid", "cancelled"]),
      ))
      .returning({ id: memberFeeAssignments.id });
    return { plan: updatedPlan, cancelledAssignments: playersCancelled.length + membersCancelled.length };
  });
}

export async function getClubFeeOverview(clubId: string) {
  const feesForClub = await db.select().from(fees).where(eq(fees.clubId, clubId));
  const feeIds = feesForClub.map((fee) => fee.id);
  if (feeIds.length === 0) return { fees: [], playerAssignments: [], memberAssignments: [] };
  const [playerRows, memberRows] = await Promise.all([
    db.select({
      assignment: feeAssignments,
      fee: fees,
      player: players,
      team: teams,
      payer: users,
    })
      .from(feeAssignments)
      .innerJoin(fees, eq(fees.id, feeAssignments.feeId))
      .innerJoin(players, eq(players.id, feeAssignments.playerId))
      .innerJoin(teams, eq(teams.id, feeAssignments.teamId))
      .innerJoin(users, eq(users.id, players.parentId))
      .where(and(eq(fees.clubId, clubId), inArray(feeAssignments.feeId, feeIds))),
    db.select({
      assignment: memberFeeAssignments,
      fee: fees,
      payer: users,
    })
      .from(memberFeeAssignments)
      .innerJoin(fees, eq(fees.id, memberFeeAssignments.feeId))
      .innerJoin(users, eq(users.id, memberFeeAssignments.userId))
      .where(and(eq(memberFeeAssignments.clubId, clubId), inArray(memberFeeAssignments.feeId, feeIds))),
  ]);
  return { fees: feesForClub, playerAssignments: playerRows, memberAssignments: memberRows };
}

export async function getMyFeeAssignments(userId: string, activeClubId?: string | null) {
  if (activeClubId === null) return { playerAssignments: [], memberAssignments: [] };
  const [primaryPlayers, guardianLinks, memberAssignments] = await Promise.all([
    db.select({ id: players.id }).from(players).where(eq(players.parentId, userId)),
    db.select({ playerId: playerGuardians.playerId }).from(playerGuardians).where(eq(playerGuardians.userId, userId)),
    db.select({
      assignment: memberFeeAssignments,
      fee: fees,
    })
      .from(memberFeeAssignments)
      .innerJoin(fees, eq(fees.id, memberFeeAssignments.feeId))
      .where(and(
        eq(memberFeeAssignments.userId, userId),
        ...(activeClubId ? [eq(memberFeeAssignments.clubId, activeClubId)] : []),
      )),
  ]);
  const playerIds = [...new Set([...primaryPlayers.map((row) => row.id), ...guardianLinks.map((row) => row.playerId)])];
  let playerAssignments: Array<{ assignment: typeof feeAssignments.$inferSelect; fee: typeof fees.$inferSelect; player: typeof players.$inferSelect }> = [];
  if (playerIds.length > 0) {
    playerAssignments = await db.select({
      assignment: feeAssignments,
      fee: fees,
      player: players,
    })
      .from(feeAssignments)
      .innerJoin(fees, eq(fees.id, feeAssignments.feeId))
      .innerJoin(players, eq(players.id, feeAssignments.playerId))
      .where(and(
        inArray(feeAssignments.playerId, playerIds),
        ...(activeClubId ? [eq(fees.clubId, activeClubId)] : []),
      ));
  }
  return { playerAssignments, memberAssignments };
}

export async function cancelClubFeeAssignment(assignmentId: string, kind: "player" | "member", expectedClubId: string) {
  return db.transaction(async (tx) => {
    if (kind === "player") {
      await tx.execute(sql`select id from fee_assignments where id = ${assignmentId} for update`);
      const [assignment] = await tx.select().from(feeAssignments).where(eq(feeAssignments.id, assignmentId));
      if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
      if (assignment.amountPaid > 0 || assignment.status === "paid") throw new Error("PAID_ASSIGNMENT_CANNOT_BE_CANCELLED");
      const [fee] = await tx.select({ clubId: fees.clubId }).from(fees).where(eq(fees.id, assignment.feeId));
      if (fee?.clubId !== expectedClubId) throw new Error("CLUB_ACCESS_DENIED");
      const [updated] = await tx.update(feeAssignments)
        .set({ status: "cancelled" })
        .where(eq(feeAssignments.id, assignmentId))
        .returning();
      return { assignment: updated, clubId: fee?.clubId };
    }
    await tx.execute(sql`select id from member_fee_assignments where id = ${assignmentId} for update`);
    const [assignment] = await tx.select().from(memberFeeAssignments).where(eq(memberFeeAssignments.id, assignmentId));
    if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
    if (assignment.clubId !== expectedClubId) throw new Error("CLUB_ACCESS_DENIED");
    if (assignment.amountPaid > 0 || assignment.status === "paid") throw new Error("PAID_ASSIGNMENT_CANNOT_BE_CANCELLED");
    const [updated] = await tx.update(memberFeeAssignments)
      .set({ status: "cancelled" })
      .where(eq(memberFeeAssignments.id, assignmentId))
      .returning();
    return { assignment: updated, clubId: assignment.clubId };
  });
}

export function feePlanAudienceLabel(audience: FeePlanAudience): string {
  return audience === "midweek" ? "Mid-week players" : audience === "coach" ? "Coaches" : "Parents";
}
