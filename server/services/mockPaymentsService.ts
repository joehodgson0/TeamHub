import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  clubs,
  feeAssignments,
  fees,
  memberFeeAssignments,
  mockPaymentMethods,
  payments,
  players,
  playerGuardians,
  refundRequests,
  type MockPaymentMethod,
} from "@shared/schema";
import { db } from "../db";

type MockMethodInput = {
  type: "card" | "apple_pay" | "google_pay" | "bank_debit";
  label: string;
  lastFour?: string | null;
};

function calculateCommission(amount: number, bps: number) {
  const platformFeeAmount = Math.round((amount * bps) / 10000);
  return { platformFeeAmount, clubNetAmount: amount - platformFeeAmount };
}

export async function getMockPaymentMethods(userId: string) {
  return db.select().from(mockPaymentMethods).where(eq(mockPaymentMethods.userId, userId));
}

export async function saveMockPaymentMethod(userId: string, input: MockMethodInput): Promise<MockPaymentMethod> {
  const [method] = await db.insert(mockPaymentMethods).values({
    id: `mpm_${randomUUID()}`,
    userId,
    type: input.type,
    label: input.label.trim(),
    lastFour: input.lastFour || null,
  }).returning();
  return method;
}

export async function deleteMockPaymentMethod(userId: string, methodId: string) {
  const deleted = await db.delete(mockPaymentMethods).where(and(
    eq(mockPaymentMethods.id, methodId),
    eq(mockPaymentMethods.userId, userId),
  )).returning();
  return deleted.length > 0;
}

export async function processMockPayment(input: {
  userId: string;
  activeClubId: string;
  outcome: "success" | "failure";
  methodId?: string;
  newMethod?: MockMethodInput;
  saveMethod?: boolean;
  feeAssignmentId?: string;
  memberFeeAssignmentId?: string;
}) {
  if (Boolean(input.feeAssignmentId) === Boolean(input.memberFeeAssignmentId)) {
    throw new Error("ONE_ASSIGNMENT_REQUIRED");
  }

  return db.transaction(async (tx) => {
    let amountDue = 0;
    let amountPaid = 0;
    let clubId: string;
    let updateTarget: "player" | "member";
    let assignmentId: string;
    if (input.feeAssignmentId) {
      await tx.execute(sql`select id from fee_assignments where id = ${input.feeAssignmentId} for update`);
      const [assignment] = await tx.select().from(feeAssignments).where(eq(feeAssignments.id, input.feeAssignmentId));
      if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
      if (assignment.status === "cancelled") throw new Error("ASSIGNMENT_CANCELLED");
      const [fee] = await tx.select().from(fees).where(eq(fees.id, assignment.feeId));
      if (!fee) throw new Error("FEE_NOT_FOUND");
      amountDue = assignment.amountDue;
      amountPaid = assignment.amountPaid;
      clubId = fee.clubId;
      updateTarget = "player";
      assignmentId = assignment.id;

      const [player] = await tx.select().from(players).where(eq(players.id, assignment.playerId));
      if (!player || player.parentId !== input.userId) {
        const guardians = player
          ? await tx.select().from(playerGuardians).where(and(
            eq(playerGuardians.playerId, player.id),
            eq(playerGuardians.userId, input.userId),
          ))
          : [];
        if (!guardians.length) throw new Error("NOT_ASSIGNMENT_OWNER");
      }
    } else {
      await tx.execute(sql`select id from member_fee_assignments where id = ${input.memberFeeAssignmentId} for update`);
      const [assignment] = await tx.select().from(memberFeeAssignments)
        .where(eq(memberFeeAssignments.id, input.memberFeeAssignmentId!));
      if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
      if (assignment.userId !== input.userId) throw new Error("NOT_ASSIGNMENT_OWNER");
      if (assignment.status === "cancelled") throw new Error("ASSIGNMENT_CANCELLED");
      amountDue = assignment.amountDue;
      amountPaid = assignment.amountPaid;
      clubId = assignment.clubId;
      updateTarget = "member";
      assignmentId = assignment.id;
    }

    if (clubId !== input.activeClubId) throw new Error("CLUB_ACCESS_DENIED");
    const amount = amountDue - amountPaid;
    if (amount <= 0) throw new Error("NO_BALANCE_DUE");

    let method: MockPaymentMethod | undefined;
    if (input.methodId) {
      const [ownedMethod] = await tx.select().from(mockPaymentMethods).where(and(
        eq(mockPaymentMethods.id, input.methodId),
        eq(mockPaymentMethods.userId, input.userId),
      ));
      if (!ownedMethod) throw new Error("PAYMENT_METHOD_NOT_FOUND");
      method = ownedMethod;
    } else if (input.newMethod) {
      if (input.saveMethod) {
        const [savedMethod] = await tx.insert(mockPaymentMethods).values({
          id: `mpm_${randomUUID()}`,
          userId: input.userId,
          type: input.newMethod.type,
          label: input.newMethod.label.trim(),
          lastFour: input.newMethod.lastFour || null,
        }).returning();
        method = savedMethod;
      } else {
        method = {
          id: `temp_${randomUUID()}`,
          userId: input.userId,
          type: input.newMethod.type,
          label: input.newMethod.label.trim(),
          lastFour: input.newMethod.lastFour || null,
          createdAt: new Date(),
        };
      }
    } else {
      throw new Error("PAYMENT_METHOD_REQUIRED");
    }

    const [club] = await tx.select({ platformFeeBps: clubs.platformFeeBps }).from(clubs).where(eq(clubs.id, clubId));
    if (!club) throw new Error("CLUB_NOT_FOUND");
    const { platformFeeAmount, clubNetAmount } = input.outcome === "success"
      ? calculateCommission(amount, club.platformFeeBps)
      : { platformFeeAmount: 0, clubNetAmount: 0 };
    const [payment] = await tx.insert(payments).values({
      id: `pay_${randomUUID()}`,
      feeAssignmentId: updateTarget === "player" ? assignmentId : null,
      memberFeeAssignmentId: updateTarget === "member" ? assignmentId : null,
      amount,
      provider: "manual",
      providerSessionId: `mock_${randomUUID()}`,
      providerPaymentId: method.id,
      status: input.outcome === "success" ? "succeeded" : "failed",
      paidByUserId: input.userId,
      commissionBps: input.outcome === "success" ? club.platformFeeBps : 0,
      platformFeeAmount,
      clubNetAmount,
    }).returning();

    if (input.outcome === "success") {
      const nextAmountPaid = amountPaid + amount;
      const nextStatus = nextAmountPaid >= amountDue ? "paid" : "partial";
      if (updateTarget === "player") {
        await tx.update(feeAssignments).set({
          amountPaid: nextAmountPaid,
          status: nextStatus,
          paidAt: nextStatus === "paid" ? new Date() : null,
        }).where(eq(feeAssignments.id, assignmentId));
      } else {
        await tx.update(memberFeeAssignments).set({
          amountPaid: nextAmountPaid,
          status: nextStatus,
          paidAt: nextStatus === "paid" ? new Date() : null,
        }).where(eq(memberFeeAssignments.id, assignmentId));
      }
    }
    return { payment, method, remaining: input.outcome === "success" ? 0 : amount };
  });
}

export async function getClubRefundRequests(clubId: string) {
  return db.select().from(refundRequests).where(eq(refundRequests.clubId, clubId));
}

export async function getMyRefundRequests(userId: string) {
  return db.select().from(refundRequests).where(eq(refundRequests.requestedByUserId, userId));
}

export async function requestCoachRefund(input: {
  userId: string;
  activeClubId: string;
  paymentId: string;
  amount: number;
  destinationLabel: string;
}) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from payments where id = ${input.paymentId} for update`);
    const [payment] = await tx.select().from(payments).where(eq(payments.id, input.paymentId));
    if (!payment || !payment.memberFeeAssignmentId || payment.paidByUserId !== input.userId) {
      throw new Error("COACH_PAYMENT_NOT_FOUND");
    }
    if (!["manual", "stripe"].includes(payment.provider) || !["succeeded", "partially_refunded"].includes(payment.status)) {
      throw new Error("PAYMENT_NOT_REFUNDABLE");
    }
    const [assignment] = await tx.select().from(memberFeeAssignments)
      .where(eq(memberFeeAssignments.id, payment.memberFeeAssignmentId));
    if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
    if (assignment.clubId !== input.activeClubId) throw new Error("CLUB_ACCESS_DENIED");
    const prior = await tx.select().from(refundRequests).where(and(
      eq(refundRequests.paymentId, input.paymentId),
      inArray(refundRequests.status, ["pending", "approved"]),
    ));
    const reserved = prior.reduce((sum, row) => sum + row.amount, 0);
    const refundable = payment.amount - payment.refundedAmount - reserved;
    if (input.amount > refundable) throw new Error("REFUND_EXCEEDS_REMAINING");
    const [request] = await tx.insert(refundRequests).values({
      id: `refund_${randomUUID()}`,
      paymentId: input.paymentId,
      clubId: assignment.clubId,
      requestedByUserId: input.userId,
      amount: input.amount,
      destinationLabel: input.destinationLabel.trim(),
    }).returning();
    return request;
  });
}

export async function decideCoachRefund(input: {
  requestId: string;
  managerId: string;
  activeClubId: string;
  decision: "issue" | "reject";
  note?: string;
}) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from refund_requests where id = ${input.requestId} for update`);
    const [request] = await tx.select().from(refundRequests).where(eq(refundRequests.id, input.requestId));
    if (!request) throw new Error("REFUND_NOT_FOUND");
    if (request.clubId !== input.activeClubId) throw new Error("CLUB_ACCESS_DENIED");
    if (request.status !== "pending") throw new Error("REFUND_ALREADY_DECIDED");
    if (input.decision === "reject") {
      const [updated] = await tx.update(refundRequests).set({
        status: "rejected",
        handledByUserId: input.managerId,
        decisionNote: input.note?.trim() || null,
        updatedAt: new Date(),
      }).where(and(
        eq(refundRequests.id, request.id),
        eq(refundRequests.status, "pending"),
      )).returning();
      return updated;
    }

    await tx.execute(sql`select id from payments where id = ${request.paymentId} for update`);
    const [payment] = await tx.select().from(payments).where(eq(payments.id, request.paymentId));
    if (!payment || !payment.memberFeeAssignmentId) throw new Error("PAYMENT_NOT_REFUNDABLE");
    const [assignment] = await tx.select().from(memberFeeAssignments)
      .where(eq(memberFeeAssignments.id, payment.memberFeeAssignmentId));
    if (!assignment) throw new Error("ASSIGNMENT_NOT_FOUND");
    if (request.amount > payment.amount - payment.refundedAmount) throw new Error("REFUND_EXCEEDS_REMAINING");

    const refundedAmount = payment.refundedAmount + request.amount;
    const originalCommission = Math.round((payment.amount * payment.commissionBps) / 10000);
    const newPlatformFeeAmount = Math.max(0, originalCommission - Math.round((originalCommission * refundedAmount) / payment.amount));
    const commissionReturned = Math.max(0, payment.platformFeeAmount - newPlatformFeeAmount);
    await tx.update(payments).set({
      refundedAmount,
      status: refundedAmount >= payment.amount ? "refunded" : "partially_refunded",
      platformFeeAmount: newPlatformFeeAmount,
      clubNetAmount: Math.max(0, payment.clubNetAmount - request.amount + commissionReturned),
    }).where(eq(payments.id, payment.id));
    const amountPaid = Math.max(0, assignment.amountPaid - request.amount);
    const status = amountPaid === 0 ? "pending" : amountPaid < assignment.amountDue ? "partial" : "paid";
    await tx.update(memberFeeAssignments).set({
      amountPaid,
      status,
      paidAt: status === "paid" ? assignment.paidAt : null,
    }).where(eq(memberFeeAssignments.id, assignment.id));
    const [updated] = await tx.update(refundRequests).set({
      status: "issued",
      handledByUserId: input.managerId,
      decisionNote: input.note?.trim() || null,
      updatedAt: new Date(),
    }).where(and(
      eq(refundRequests.id, request.id),
      eq(refundRequests.status, "pending"),
    )).returning();
    return updated;
  });
}
