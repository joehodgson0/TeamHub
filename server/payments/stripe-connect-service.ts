import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import Stripe from "stripe";
import {
  clubStripeAccounts,
  feeAssignments,
  fees,
  memberFeeAssignments,
  payments,
  refundRequests,
  stripeCustomers,
  type PaymentMode,
} from "@shared/schema";
import { db } from "../db";
import { storage } from "../storage";
import { getConfiguredStripeMode, getStripeCredentials, getUncachableStripeClient } from "../stripeClient";

type AssignmentKind = "player" | "member";
type PayableAssignment = {
  id: string;
  kind: AssignmentKind;
  amountDue: number;
  amountPaid: number;
  feeId: string;
  clubId: string;
  fee: typeof fees.$inferSelect;
  playerName?: string;
};

export function calculateCommission(amount: number, commissionBps: number) {
  const platformFeeAmount = Math.min(
    amount,
    Math.max(0, Math.round((amount * commissionBps) / 10_000)),
  );
  return {
    platformFeeAmount,
    clubNetAmount: amount - platformFeeAmount,
  };
}

async function loadPayableAssignment(
  userId: string,
  kind: AssignmentKind,
  assignmentId: string,
): Promise<PayableAssignment> {
  if (kind === "player") {
    const assignment = await storage.getFeeAssignment(assignmentId);
    if (!assignment) throw new Error("FEE_ASSIGNMENT_NOT_FOUND");
    const player = await storage.getPlayer(assignment.playerId);
    if (!player || !(await storage.isPlayerGuardian(player.id, userId))) {
      throw new Error("FEE_ASSIGNMENT_ACCESS_DENIED");
    }
    const fee = await storage.getFee(assignment.feeId);
    if (!fee) throw new Error("FEE_NOT_FOUND");
    if (assignment.status === "cancelled") throw new Error("FEE_ASSIGNMENT_CANCELLED");
    if (assignment.status === "paid") throw new Error("FEE_ALREADY_PAID");
    return {
      id: assignment.id,
      kind,
      amountDue: assignment.amountDue,
      amountPaid: assignment.amountPaid,
      feeId: fee.id,
      clubId: fee.clubId,
      fee,
      playerName: player.name,
    };
  }

  const [assignment] = await db.select().from(memberFeeAssignments)
    .where(eq(memberFeeAssignments.id, assignmentId));
  if (!assignment) throw new Error("FEE_ASSIGNMENT_NOT_FOUND");
  if (assignment.userId !== userId) throw new Error("FEE_ASSIGNMENT_ACCESS_DENIED");
  const [fee] = await db.select().from(fees).where(eq(fees.id, assignment.feeId));
  if (!fee) throw new Error("FEE_NOT_FOUND");
  if (assignment.status === "cancelled") throw new Error("FEE_ASSIGNMENT_CANCELLED");
  if (assignment.status === "paid") throw new Error("FEE_ALREADY_PAID");
  return {
    id: assignment.id,
    kind,
    amountDue: assignment.amountDue,
    amountPaid: assignment.amountPaid,
    feeId: fee.id,
    clubId: assignment.clubId,
    fee,
  };
}

async function requireReadyDestinationAccount(
  stripe: Stripe,
  clubId: string,
  mode: PaymentMode,
): Promise<string> {
  const [account] = await db.select().from(clubStripeAccounts).where(and(
    eq(clubStripeAccounts.clubId, clubId),
    eq(clubStripeAccounts.mode, mode),
  ));
  if (!account) throw new Error("CLUB_PAYOUTS_NOT_CONFIGURED");

  const remote = await stripe.accounts.retrieve(account.stripeAccountId);
  await db.update(clubStripeAccounts).set({
    chargesEnabled: remote.charges_enabled,
    payoutsEnabled: remote.payouts_enabled,
    detailsSubmitted: remote.details_submitted,
    updatedAt: new Date(),
  }).where(and(
    eq(clubStripeAccounts.clubId, clubId),
    eq(clubStripeAccounts.mode, mode),
  ));
  if (!remote.charges_enabled || !remote.payouts_enabled) {
    throw new Error("CLUB_PAYOUTS_NOT_READY");
  }
  return account.stripeAccountId;
}

async function createOrGetStripeCustomer(
  stripe: Stripe,
  userId: string,
  mode: PaymentMode,
): Promise<string> {
  const [stored] = await db.select().from(stripeCustomers).where(and(
    eq(stripeCustomers.userId, userId),
    eq(stripeCustomers.mode, mode),
  ));
  if (stored) return stored.stripeCustomerId;

  const user = await storage.getUser(userId);
  if (!user?.email) throw new Error("USER_EMAIL_REQUIRED");
  const customer = await stripe.customers.create({
    email: user.email,
    name: [user.firstName, user.lastName].filter(Boolean).join(" ") || undefined,
    metadata: { teamHubUserId: userId },
  }, {
    idempotencyKey: `teamhub-customer-${mode}-${userId}`,
  });

  await db.insert(stripeCustomers).values({
    userId,
    mode,
    stripeCustomerId: customer.id,
  }).onConflictDoNothing();
  const [saved] = await db.select().from(stripeCustomers).where(and(
    eq(stripeCustomers.userId, userId),
    eq(stripeCustomers.mode, mode),
  ));
  if (!saved) throw new Error("STRIPE_CUSTOMER_SAVE_FAILED");
  return saved.stripeCustomerId;
}

async function createPendingPayment(input: {
  userId: string;
  assignment: PayableAssignment;
  mode: PaymentMode;
  amount: number;
  commissionBps: number;
}) {
  const id = `pay_${randomUUID()}`;
  const targetCondition = input.assignment.kind === "player"
    ? eq(payments.feeAssignmentId, input.assignment.id)
    : eq(payments.memberFeeAssignmentId, input.assignment.id);
  const { platformFeeAmount, clubNetAmount } = calculateCommission(
    input.amount,
    input.commissionBps,
  );

  return db.transaction(async (tx) => {
    await tx.execute(sql`
      select pg_advisory_xact_lock(hashtext(${
        `stripe-payment:${input.mode}:${input.assignment.kind}:${input.assignment.id}`
      }))
    `);
    const [pending] = await tx.select({ id: payments.id }).from(payments).where(and(
      targetCondition,
      eq(payments.provider, "stripe"),
      eq(payments.paymentMode, input.mode),
      eq(payments.status, "pending"),
    )).limit(1);
    if (pending) throw new Error("PAYMENT_ALREADY_IN_PROGRESS");

    const [payment] = await tx.insert(payments).values({
      id,
      feeAssignmentId: input.assignment.kind === "player" ? input.assignment.id : null,
      memberFeeAssignmentId: input.assignment.kind === "member" ? input.assignment.id : null,
      amount: input.amount,
      provider: "stripe",
      paymentMode: input.mode,
      providerSessionId: `pending:${id}`,
      status: "pending",
      paidByUserId: input.userId,
      commissionBps: input.commissionBps,
      platformFeeAmount,
      clubNetAmount,
    }).returning();
    return payment;
  });
}

function paymentMetadata(input: {
  paymentId: string;
  assignment: PayableAssignment;
  userId: string;
}) {
  return {
    paymentRecordId: input.paymentId,
    assignmentKind: input.assignment.kind,
    assignmentId: input.assignment.id,
    feeId: input.assignment.feeId,
    clubId: input.assignment.clubId,
    payerUserId: input.userId,
  };
}

function getModeOrThrow(): PaymentMode {
  const mode = getConfiguredStripeMode();
  if (mode === "disabled") throw new Error("STRIPE_PAYMENTS_DISABLED");
  return mode;
}

function getRequiredPublicConfig(credentials: Awaited<ReturnType<typeof getStripeCredentials>>) {
  if (!credentials.publishableKey || !credentials.webhookSecret) {
    throw new Error("STRIPE_CHECKOUT_NOT_READY");
  }
  return credentials.publishableKey;
}

export async function createStripeCheckoutForFee(input: {
  userId: string;
  assignmentKind: AssignmentKind;
  assignmentId: string;
  saveForLater: boolean;
  successUrl: string;
  cancelUrl: string;
}) {
  const mode = getModeOrThrow();
  const credentials = await getStripeCredentials();
  getRequiredPublicConfig(credentials);
  const stripe = new Stripe(credentials.secretKey);
  const assignment = await loadPayableAssignment(input.userId, input.assignmentKind, input.assignmentId);
  const amount = assignment.amountDue - assignment.amountPaid;
  if (amount <= 0) throw new Error("NO_AMOUNT_DUE");
  const destinationAccountId = await requireReadyDestinationAccount(stripe, assignment.clubId, mode);
  const club = await storage.getClub(assignment.clubId);
  if (!club) throw new Error("CLUB_NOT_FOUND");
  const payer = await storage.getUser(input.userId);
  if (!payer?.email) throw new Error("USER_EMAIL_REQUIRED");
  const customerId = input.saveForLater
    ? await createOrGetStripeCustomer(stripe, input.userId, mode)
    : undefined;

  const payment = await createPendingPayment({
    userId: input.userId,
    assignment,
    mode,
    amount,
    commissionBps: club.platformFeeBps || 0,
  });
  const metadata = paymentMetadata({
    paymentId: payment.id,
    assignment,
    userId: input.userId,
  });
  const { platformFeeAmount } = calculateCommission(amount, club.platformFeeBps || 0);

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer: customerId,
      customer_email: customerId ? undefined : payer.email,
      client_reference_id: payment.id,
      line_items: [{
        price_data: {
          currency: assignment.fee.currency.toLowerCase(),
          unit_amount: amount,
          product_data: {
            name: assignment.fee.name,
            description: assignment.playerName
              ? `${club.name} · ${assignment.playerName}`
              : club.name,
          },
        },
        quantity: 1,
      }],
      payment_intent_data: {
        ...(platformFeeAmount > 0 ? { application_fee_amount: platformFeeAmount } : {}),
        transfer_data: { destination: destinationAccountId },
        ...(input.saveForLater ? { setup_future_usage: "off_session" as const } : {}),
        metadata,
      },
      metadata,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    }, {
      idempotencyKey: `teamhub-checkout-${payment.id}`,
    });

    if (!session.url) throw new Error("STRIPE_CHECKOUT_URL_MISSING");
    await db.update(payments).set({
      providerSessionId: session.id,
    }).where(eq(payments.id, payment.id));
    return { paymentId: payment.id, sessionId: session.id, checkoutUrl: session.url, mode };
  } catch (error) {
    await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
    throw error;
  }
}

export async function createStripePaymentIntentForFee(input: {
  userId: string;
  assignmentKind: AssignmentKind;
  assignmentId: string;
  saveForLater: boolean;
}) {
  const mode = getModeOrThrow();
  const credentials = await getStripeCredentials();
  const publishableKey = getRequiredPublicConfig(credentials);
  const stripe = new Stripe(credentials.secretKey);
  const assignment = await loadPayableAssignment(input.userId, input.assignmentKind, input.assignmentId);
  const amount = assignment.amountDue - assignment.amountPaid;
  if (amount <= 0) throw new Error("NO_AMOUNT_DUE");
  const destinationAccountId = await requireReadyDestinationAccount(stripe, assignment.clubId, mode);
  const club = await storage.getClub(assignment.clubId);
  if (!club) throw new Error("CLUB_NOT_FOUND");
  const payment = await createPendingPayment({
    userId: input.userId,
    assignment,
    mode,
    amount,
    commissionBps: club.platformFeeBps || 0,
  });
  const customerId = await createOrGetStripeCustomer(stripe, input.userId, mode);
  const metadata = paymentMetadata({
    paymentId: payment.id,
    assignment,
    userId: input.userId,
  });
  const { platformFeeAmount } = calculateCommission(amount, club.platformFeeBps || 0);

  try {
    const intent = await stripe.paymentIntents.create({
      amount,
      currency: assignment.fee.currency.toLowerCase(),
      customer: customerId,
      receipt_email: (await storage.getUser(input.userId))?.email,
      payment_method_types: ["card"],
      ...(input.saveForLater ? { setup_future_usage: "off_session" as const } : {}),
      ...(platformFeeAmount > 0 ? { application_fee_amount: platformFeeAmount } : {}),
      transfer_data: { destination: destinationAccountId },
      description: `${assignment.fee.name} · ${club.name}`,
      metadata,
    }, {
      idempotencyKey: `teamhub-payment-${payment.id}`,
    });
    if (!intent.client_secret) throw new Error("STRIPE_PAYMENT_INTENT_SECRET_MISSING");

    const ephemeralKey = await stripe.ephemeralKeys.create(
      { customer: customerId },
      { apiVersion: Stripe.API_VERSION },
    );
    await db.update(payments).set({
      providerSessionId: intent.id,
      providerPaymentId: intent.id,
    }).where(eq(payments.id, payment.id));

    return {
      paymentId: payment.id,
      paymentIntentId: intent.id,
      paymentIntentClientSecret: intent.client_secret,
      customerId,
      customerEphemeralKeySecret: ephemeralKey.secret,
      publishableKey,
      mode,
      amount,
      currency: assignment.fee.currency.toUpperCase(),
    };
  } catch (error) {
    await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
    throw error;
  }
}

export async function getClubStripeAccountStatus(clubId: string) {
  const mode = getModeOrThrow();
  const stripe = await getUncachableStripeClient();
  const [stored] = await db.select().from(clubStripeAccounts).where(and(
    eq(clubStripeAccounts.clubId, clubId),
    eq(clubStripeAccounts.mode, mode),
  ));
  if (!stored) {
    return {
      connected: false,
      mode,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
      ready: false,
    };
  }

  const remote = await stripe.accounts.retrieve(stored.stripeAccountId);
  const accountState = {
    chargesEnabled: remote.charges_enabled,
    payoutsEnabled: remote.payouts_enabled,
    detailsSubmitted: remote.details_submitted,
  };
  await db.update(clubStripeAccounts).set({
    ...accountState,
    updatedAt: new Date(),
  }).where(and(
    eq(clubStripeAccounts.clubId, clubId),
    eq(clubStripeAccounts.mode, mode),
  ));
  return {
    connected: true,
    mode,
    ...accountState,
    ready: accountState.chargesEnabled && accountState.payoutsEnabled,
  };
}

export async function createClubStripeOnboardingLink(input: {
  clubId: string;
  managerEmail: string;
  returnUrl: string;
  refreshUrl: string;
}) {
  const mode = getModeOrThrow();
  const stripe = await getUncachableStripeClient();
  const club = await storage.getClub(input.clubId);
  if (!club) throw new Error("CLUB_NOT_FOUND");
  let [stored] = await db.select().from(clubStripeAccounts).where(and(
    eq(clubStripeAccounts.clubId, input.clubId),
    eq(clubStripeAccounts.mode, mode),
  ));

  if (!stored) {
    const account = await stripe.accounts.create({
      type: "express",
      country: "GB",
      email: input.managerEmail,
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      business_profile: { name: club.name },
      metadata: { teamHubClubId: input.clubId },
    }, {
      idempotencyKey: `teamhub-connect-${mode}-${input.clubId}`,
    });
    const [created] = await db.insert(clubStripeAccounts).values({
      clubId: input.clubId,
      mode,
      stripeAccountId: account.id,
      chargesEnabled: account.charges_enabled,
      payoutsEnabled: account.payouts_enabled,
      detailsSubmitted: account.details_submitted,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: [clubStripeAccounts.clubId, clubStripeAccounts.mode],
      set: {
        stripeAccountId: account.id,
        chargesEnabled: account.charges_enabled,
        payoutsEnabled: account.payouts_enabled,
        detailsSubmitted: account.details_submitted,
        updatedAt: new Date(),
      },
    }).returning();
    stored = created;
  }

  const remote = await stripe.accounts.retrieve(stored.stripeAccountId);
  if (remote.details_submitted && remote.charges_enabled && remote.payouts_enabled) {
    const loginLink = await stripe.accounts.createLoginLink(stored.stripeAccountId);
    return { url: loginLink.url, mode, action: "manage" as const };
  }

  const link = await stripe.accountLinks.create({
    account: stored.stripeAccountId,
    refresh_url: input.refreshUrl,
    return_url: input.returnUrl,
    type: "account_onboarding",
  });
  return { url: link.url, mode, action: "onboarding" as const };
}

export async function finalizeStripePayment(input: {
  paymentId: string;
  providerPaymentId: string;
  receiptUrl?: string | null;
}) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from payments where id = ${input.paymentId} for update`);
    const [payment] = await tx.select().from(payments).where(eq(payments.id, input.paymentId));
    if (!payment || payment.provider !== "stripe") return null;
    if (payment.status === "succeeded") return payment;

    await tx.update(payments).set({
      status: "succeeded",
      providerPaymentId: input.providerPaymentId,
      receiptUrl: input.receiptUrl || payment.receiptUrl,
    }).where(eq(payments.id, payment.id));

    if (payment.feeAssignmentId) {
      await tx.execute(sql`select id from fee_assignments where id = ${payment.feeAssignmentId} for update`);
      const [assignment] = await tx.select().from(feeAssignments)
        .where(eq(feeAssignments.id, payment.feeAssignmentId));
      if (assignment) {
        const amountPaid = Math.min(assignment.amountDue, assignment.amountPaid + payment.amount);
        const status = amountPaid >= assignment.amountDue ? "paid" : "partial";
        await tx.update(feeAssignments).set({
          amountPaid,
          status,
          paidAt: status === "paid" ? new Date() : null,
        }).where(eq(feeAssignments.id, assignment.id));
      }
    } else if (payment.memberFeeAssignmentId) {
      await tx.execute(sql`select id from member_fee_assignments where id = ${payment.memberFeeAssignmentId} for update`);
      const [assignment] = await tx.select().from(memberFeeAssignments)
        .where(eq(memberFeeAssignments.id, payment.memberFeeAssignmentId));
      if (assignment) {
        const amountPaid = Math.min(assignment.amountDue, assignment.amountPaid + payment.amount);
        const status = amountPaid >= assignment.amountDue ? "paid" : "partial";
        await tx.update(memberFeeAssignments).set({
          amountPaid,
          status,
          paidAt: status === "paid" ? new Date() : null,
        }).where(eq(memberFeeAssignments.id, assignment.id));
      }
    }
    return payment;
  });
}

export async function applyStripeRefundTotal(input: {
  paymentIntentId: string;
  refundedAmount: number;
  refundIds?: string[];
}) {
  const [payment] = await db.select().from(payments).where(and(
    eq(payments.provider, "stripe"),
    eq(payments.providerSessionId, input.paymentIntentId),
  ));
  if (!payment) return null;

  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from payments where id = ${payment.id} for update`);
    const [current] = await tx.select().from(payments).where(eq(payments.id, payment.id));
    if (!current) return null;
    const refundedAmount = Math.min(current.amount, Math.max(0, input.refundedAmount));
    const refundDelta = refundedAmount - current.refundedAmount;
    if (refundDelta <= 0) return current;

    const originalCommission = Math.round((current.amount * current.commissionBps) / 10_000);
    const remainingCommission = Math.max(
      0,
      originalCommission - Math.round((originalCommission * refundedAmount) / current.amount),
    );
    const commissionReturned = Math.max(0, current.platformFeeAmount - remainingCommission);
    await tx.update(payments).set({
      refundedAmount,
      status: refundedAmount >= current.amount ? "refunded" : "partially_refunded",
      platformFeeAmount: remainingCommission,
      clubNetAmount: Math.max(0, current.clubNetAmount - refundDelta + commissionReturned),
    }).where(eq(payments.id, current.id));

    if (current.feeAssignmentId) {
      await tx.execute(sql`select id from fee_assignments where id = ${current.feeAssignmentId} for update`);
      const [assignment] = await tx.select().from(feeAssignments).where(eq(feeAssignments.id, current.feeAssignmentId));
      if (assignment) {
        const amountPaid = Math.max(0, assignment.amountPaid - refundDelta);
        await tx.update(feeAssignments).set({
          amountPaid,
          status: assignment.status === "cancelled"
            ? "cancelled"
            : amountPaid === 0 ? "pending" : amountPaid < assignment.amountDue ? "partial" : "paid",
          paidAt: amountPaid >= assignment.amountDue ? assignment.paidAt : null,
        }).where(eq(feeAssignments.id, assignment.id));
      }
    } else if (current.memberFeeAssignmentId) {
      await tx.execute(sql`select id from member_fee_assignments where id = ${current.memberFeeAssignmentId} for update`);
      const [assignment] = await tx.select().from(memberFeeAssignments).where(eq(memberFeeAssignments.id, current.memberFeeAssignmentId));
      if (assignment) {
        const amountPaid = Math.max(0, assignment.amountPaid - refundDelta);
        await tx.update(memberFeeAssignments).set({
          amountPaid,
          status: assignment.status === "cancelled"
            ? "cancelled"
            : amountPaid === 0 ? "pending" : amountPaid < assignment.amountDue ? "partial" : "paid",
          paidAt: amountPaid >= assignment.amountDue ? assignment.paidAt : null,
        }).where(eq(memberFeeAssignments.id, assignment.id));
      }
    }

    if (input.refundIds?.length) {
      await tx.update(refundRequests).set({
        status: "issued",
        updatedAt: new Date(),
      }).where(and(
        eq(refundRequests.paymentId, current.id),
        inArray(refundRequests.providerRefundId, input.refundIds),
      ));
    }
    return current;
  });
}

export async function confirmStripePaymentIntent(input: {
  paymentId: string;
  paymentIntentId: string;
  userId: string;
}) {
  const payment = await storage.getPayment(input.paymentId);
  if (!payment || payment.provider !== "stripe" || payment.paidByUserId !== input.userId) {
    throw new Error("PAYMENT_NOT_FOUND");
  }
  if (payment.paymentMode !== getModeOrThrow()) throw new Error("PAYMENT_MODE_MISMATCH");
  const stripe = await getUncachableStripeClient();
  const intent = await stripe.paymentIntents.retrieve(input.paymentIntentId, {
    expand: ["latest_charge"],
  });
  if (
    intent.id !== payment.providerSessionId ||
    intent.metadata.paymentRecordId !== payment.id
  ) {
    throw new Error("PAYMENT_CONFIRMATION_MISMATCH");
  }
  if (intent.status !== "succeeded") {
    throw new Error("PAYMENT_NOT_SUCCEEDED");
  }
  const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  const finalized = await finalizeStripePayment({
    paymentId: payment.id,
    providerPaymentId: intent.id,
    receiptUrl: charge && !charge.deleted ? charge.receipt_url : null,
  });
  return finalized;
}

export async function confirmStripeCheckoutSession(input: {
  sessionId: string;
  userId: string;
}) {
  const [payment] = await db.select().from(payments).where(and(
    eq(payments.provider, "stripe"),
    eq(payments.providerSessionId, input.sessionId),
  ));
  if (!payment || payment.paidByUserId !== input.userId) throw new Error("PAYMENT_NOT_FOUND");
  if (payment.paymentMode !== getModeOrThrow()) throw new Error("PAYMENT_MODE_MISMATCH");
  const stripe = await getUncachableStripeClient();
  const session = await stripe.checkout.sessions.retrieve(input.sessionId, {
    expand: ["payment_intent.latest_charge"],
  });
  if (session.metadata?.paymentRecordId !== payment.id) {
    throw new Error("PAYMENT_CONFIRMATION_MISMATCH");
  }
  if (session.payment_status !== "paid") throw new Error("PAYMENT_NOT_SUCCEEDED");

  const intent = session.payment_intent;
  const intentId = typeof intent === "string" ? intent : intent?.id;
  if (!intentId) throw new Error("PAYMENT_INTENT_MISSING");
  const expandedIntent = typeof intent === "object" ? intent : await stripe.paymentIntents.retrieve(intentId, {
    expand: ["latest_charge"],
  });
  const charge = typeof expandedIntent.latest_charge === "object" ? expandedIntent.latest_charge : null;
  return finalizeStripePayment({
    paymentId: payment.id,
    providerPaymentId: intentId,
    receiptUrl: charge && !charge.deleted ? charge.receipt_url : null,
  });
}

export async function issueStripeRefundRequest(input: {
  requestId: string;
  managerId: string;
  activeClubId: string;
  note?: string;
}) {
  const [request] = await db.select().from(refundRequests).where(eq(refundRequests.id, input.requestId));
  if (!request) throw new Error("REFUND_NOT_FOUND");
  if (request.clubId !== input.activeClubId) throw new Error("CLUB_ACCESS_DENIED");
  if (request.status !== "pending" && request.status !== "approved") throw new Error("REFUND_ALREADY_DECIDED");

  const payment = await storage.getPayment(request.paymentId);
  if (!payment || payment.provider !== "stripe" || !payment.providerSessionId.startsWith("pi_")) {
    throw new Error("PAYMENT_NOT_REFUNDABLE");
  }
  const mode = getModeOrThrow();
  if (payment.paymentMode !== mode) throw new Error("PAYMENT_MODE_MISMATCH");
  const refundable = payment.amount - payment.refundedAmount;
  if (request.amount <= 0 || request.amount > refundable) throw new Error("REFUND_EXCEEDS_REMAINING");

  const stripe = await getUncachableStripeClient();
  const refund = await stripe.refunds.create({
    payment_intent: payment.providerSessionId,
    amount: request.amount,
    reverse_transfer: true,
    refund_application_fee: true,
    metadata: { teamHubRefundRequestId: request.id },
  }, {
    idempotencyKey: `teamhub-refund-${request.id}`,
  });
  if (refund.status === "failed" || refund.status === "canceled") {
    throw new Error("STRIPE_REFUND_FAILED");
  }

  if (refund.status === "succeeded") {
    await applyStripeRefundTotal({
      paymentIntentId: payment.providerSessionId,
      refundedAmount: payment.refundedAmount + request.amount,
      refundIds: [refund.id],
    });
    const [updated] = await db.update(refundRequests).set({
      status: "issued",
      providerRefundId: refund.id,
      handledByUserId: input.managerId,
      decisionNote: input.note?.trim() || null,
      updatedAt: new Date(),
    }).where(and(
      eq(refundRequests.id, request.id),
      inArray(refundRequests.status, ["pending", "approved"]),
    )).returning();
    return updated;
  }

  const [updated] = await db.update(refundRequests).set({
    status: "approved",
    providerRefundId: refund.id,
    handledByUserId: input.managerId,
    decisionNote: input.note?.trim() || "Refund is processing in Stripe.",
    updatedAt: new Date(),
  }).where(and(
    eq(refundRequests.id, request.id),
    inArray(refundRequests.status, ["pending", "approved"]),
  )).returning();
  return updated;
}
