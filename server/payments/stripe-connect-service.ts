import { randomUUID } from "node:crypto";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import Stripe from "stripe";
import {
  clubDirectStripeAccounts,
  clubStripeAccounts,
  feeAssignments,
  fees,
  memberFeeAssignments,
  kitCatalogueVariants,
  kitOrderLines,
  kitOrders,
  kitOrderStatusHistory,
  membershipPaymentAllocations,
  membershipPaymentScheduleItems,
  payments,
  refundRequests,
  stripeConnectedCustomers,
  type PaymentMode,
} from "@shared/schema";
import { db } from "../db";
import { storage } from "../storage";
import {
  getConfiguredStripeMode,
  getStripeCredentials,
  getUncachableStripeClient,
  isManagedStripeWebhookReady,
} from "../stripeClient";
import {
  buildDirectPaymentIntentParams,
  buildStripeRefundParams,
  calculateCommission,
  calculateRefundLedger,
  isAuthorizedFeePayer,
  shouldFinalizePayment,
} from "./payment-rules";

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

const DIRECT_ACCOUNT_API_VERSION = "2026-11-18.endive" as Stripe.LatestApiVersion;

export function directAccountOptions(stripeAccountId: string): Stripe.RequestOptions {
  return { stripeAccount: stripeAccountId };
}

function isDirectChargeAccount(account: Stripe.Account): boolean {
  return account.controller?.fees?.payer === "account"
    && account.controller.losses?.payments === "stripe"
    && account.controller.requirement_collection === "stripe"
    && account.controller.stripe_dashboard?.type === "express";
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
    const isGuardian = player ? await storage.isPlayerGuardian(player.id, userId) : false;
    if (!player || !isAuthorizedFeePayer({
      kind,
      requestedUserId: userId,
      isGuardian,
    })) {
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
  if (!isAuthorizedFeePayer({
    kind,
    requestedUserId: userId,
    assignmentOwnerUserId: assignment.userId,
  })) throw new Error("FEE_ASSIGNMENT_ACCESS_DENIED");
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

export async function requireReadyDirectAccount(
  stripe: Stripe,
  clubId: string,
  mode: PaymentMode,
): Promise<string> {
  const [account] = await db.select().from(clubDirectStripeAccounts).where(and(
    eq(clubDirectStripeAccounts.clubId, clubId),
    eq(clubDirectStripeAccounts.mode, mode),
  ));
  if (!account) throw new Error("CLUB_PAYOUTS_NOT_CONFIGURED");

  const remote = await stripe.accounts.retrieve(account.stripeAccountId, {}, {
    apiVersion: DIRECT_ACCOUNT_API_VERSION,
  });
  await db.update(clubDirectStripeAccounts).set({
    chargesEnabled: remote.charges_enabled,
    payoutsEnabled: remote.payouts_enabled,
    detailsSubmitted: remote.details_submitted,
    updatedAt: new Date(),
  }).where(eq(clubDirectStripeAccounts.stripeAccountId, account.stripeAccountId));
  if (!isDirectChargeAccount(remote)) throw new Error("CLUB_STRIPE_ACCOUNT_REONBOARDING_REQUIRED");
  if (!remote.charges_enabled || !remote.payouts_enabled) {
    throw new Error("CLUB_PAYOUTS_NOT_READY");
  }
  return account.stripeAccountId;
}

export async function createOrGetConnectedStripeCustomer(
  stripe: Stripe,
  userId: string,
  mode: PaymentMode,
  stripeAccountId: string,
): Promise<string> {
  const [stored] = await db.select().from(stripeConnectedCustomers).where(and(
    eq(stripeConnectedCustomers.userId, userId),
    eq(stripeConnectedCustomers.mode, mode),
    eq(stripeConnectedCustomers.stripeAccountId, stripeAccountId),
  ));
  if (stored) return stored.stripeCustomerId;

  const user = await storage.getUser(userId);
  if (!user?.email) throw new Error("USER_EMAIL_REQUIRED");
  const customer = await stripe.customers.create({
    email: user.email,
    name: [user.firstName, user.lastName].filter(Boolean).join(" ") || undefined,
    metadata: { teamHubUserId: userId },
  }, {
    ...directAccountOptions(stripeAccountId),
    idempotencyKey: `teamhub-connected-customer-${mode}-${stripeAccountId}-${userId}`,
  });

  await db.insert(stripeConnectedCustomers).values({
    userId,
    mode,
    stripeAccountId,
    stripeCustomerId: customer.id,
  }).onConflictDoNothing();
  const [saved] = await db.select().from(stripeConnectedCustomers).where(and(
    eq(stripeConnectedCustomers.userId, userId),
    eq(stripeConnectedCustomers.mode, mode),
    eq(stripeConnectedCustomers.stripeAccountId, stripeAccountId),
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
  stripeAccountId: string;
  chargeType: "direct";
}) {
  const id = `pay_${randomUUID()}`;
  const targetCondition = input.assignment.kind === "player"
    ? eq(payments.feeAssignmentId, input.assignment.id)
    : eq(payments.memberFeeAssignmentId, input.assignment.id);
  const { platformFeeAmount, clubNetAmount } = calculateCommission(
    input.amount,
    input.commissionBps,
  );

  return db.transaction(async (tx: any) => {
    await tx.execute(sql`
      select pg_advisory_xact_lock(hashtext(${
        `stripe-payment:${input.mode}:${input.assignment.kind}:${input.assignment.id}`
      }))
    `);
    const [pending] = await tx.select().from(payments).where(and(
      targetCondition,
      eq(payments.provider, "stripe"),
      eq(payments.paymentMode, input.mode),
      eq(payments.status, "pending"),
    )).limit(1);
    if (pending) {
      if (pending.amount !== input.amount) throw new Error("PAYMENT_ALREADY_IN_PROGRESS");
      if (pending.chargeType !== input.chargeType || pending.stripeAccountId !== input.stripeAccountId) {
        throw new Error("PAYMENT_ALREADY_IN_PROGRESS");
      }
      return pending;
    }

    const [payment] = await tx.insert(payments).values({
      id,
      feeAssignmentId: input.assignment.kind === "player" ? input.assignment.id : null,
      memberFeeAssignmentId: input.assignment.kind === "member" ? input.assignment.id : null,
      amount: input.amount,
      provider: "stripe",
      paymentMode: input.mode,
      providerSessionId: `pending:${id}`,
      stripeAccountId: input.stripeAccountId,
      chargeType: input.chargeType,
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

export function getModeOrThrow(): PaymentMode {
  const mode = getConfiguredStripeMode();
  if (mode === "disabled") throw new Error("STRIPE_PAYMENTS_DISABLED");
  return mode;
}

function getConnectAccountCountry(): string {
  const country = (process.env.STRIPE_CONNECT_ACCOUNT_COUNTRY || "GB").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new Error("INVALID_CONNECT_ACCOUNT_COUNTRY");
  return country;
}

export function getRequiredPublicConfig(credentials: Awaited<ReturnType<typeof getStripeCredentials>>) {
  if (!credentials.publishableKey || !isManagedStripeWebhookReady()) {
    throw new Error("STRIPE_CHECKOUT_NOT_READY");
  }
  return credentials.publishableKey;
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
  const stripeAccountId = await requireReadyDirectAccount(stripe, assignment.clubId, mode);
  const club = await storage.getClub(assignment.clubId);
  if (!club) throw new Error("CLUB_NOT_FOUND");
  let payment = await createPendingPayment({
    userId: input.userId,
    assignment,
    mode,
    amount,
    commissionBps: club.platformFeeBps || 0,
    stripeAccountId,
    chargeType: "direct",
  });
  const accountRequestOptions = directAccountOptions(stripeAccountId);
  const metadata = paymentMetadata({
    paymentId: payment.id,
    assignment,
    userId: input.userId,
  });
  const { platformFeeAmount } = calculateCommission(amount, club.platformFeeBps || 0);

  try {
    const customerId = input.saveForLater
      ? await createOrGetConnectedStripeCustomer(stripe, input.userId, mode, stripeAccountId)
      : undefined;
    let intent: Stripe.PaymentIntent | undefined;
    if (payment.providerSessionId.startsWith("cs_")) {
      throw new Error("PAYMENT_ALREADY_IN_PROGRESS");
    }
    if (payment.providerSessionId.startsWith("pi_")) {
      intent = await stripe.paymentIntents.retrieve(
        payment.providerSessionId,
        { expand: ["latest_charge.balance_transaction"] },
        accountRequestOptions,
      );
      if (intent.status === "succeeded") {
        const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
        const balanceTransaction = charge && typeof charge.balance_transaction === "object"
          ? charge.balance_transaction
          : null;
        await finalizeStripePayment({
          paymentId: payment.id,
          providerPaymentId: intent.id,
          receiptUrl: charge?.receipt_url,
          stripeProcessingFeeAmount: balanceTransaction?.fee,
        });
        throw new Error("FEE_ALREADY_PAID");
      }
      if (intent.status === "canceled") {
        await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
        payment = await createPendingPayment({
          userId: input.userId,
          assignment,
          mode,
          amount,
          commissionBps: club.platformFeeBps || 0,
          stripeAccountId,
          chargeType: "direct",
        });
      } else if (!["requires_payment_method", "requires_confirmation", "requires_action"].includes(intent.status)) {
        throw new Error("PAYMENT_ALREADY_IN_PROGRESS");
      } else {
        intent = await stripe.paymentIntents.update(intent.id, {
          setup_future_usage: input.saveForLater ? "off_session" : "",
          ...(customerId ? { customer: customerId } : {}),
        }, accountRequestOptions);
      }
    }
    if (!intent) {
      intent = await stripe.paymentIntents.create(buildDirectPaymentIntentParams({
        amount,
        currency: assignment.fee.currency.toLowerCase(),
        customerId,
        receiptEmail: (await storage.getUser(input.userId))?.email || undefined,
        saveForLater: input.saveForLater,
        platformFeeAmount,
        description: `${assignment.fee.name} · ${club.name}`,
        metadata,
      }), {
        ...accountRequestOptions,
        idempotencyKey: `teamhub-payment-${payment.id}`,
      });
    }
    if (!intent) throw new Error("STRIPE_PAYMENT_INTENT_MISSING");
    if (!intent.client_secret) throw new Error("STRIPE_PAYMENT_INTENT_SECRET_MISSING");

    let customerEphemeralKeySecret: string | undefined;
    let customerSessionClientSecret: string | undefined;
    if (customerId) {
      const ephemeralKey = await stripe.ephemeralKeys.create(
        { customer: customerId },
        { ...accountRequestOptions, apiVersion: Stripe.API_VERSION },
      );
      const customerSession = await stripe.customerSessions.create({
        customer: customerId,
        components: {
          payment_element: {
            enabled: true,
            features: {
              payment_method_redisplay: "enabled",
              payment_method_redisplay_limit: 3,
              payment_method_remove: "enabled",
              payment_method_allow_redisplay_filters: ["always", "limited"],
            },
          },
        },
      }, accountRequestOptions);
      customerEphemeralKeySecret = ephemeralKey.secret;
      customerSessionClientSecret = customerSession.client_secret;
    }
    await db.update(payments).set({
      providerSessionId: intent.id,
      providerPaymentId: intent.id,
    }).where(eq(payments.id, payment.id));

    return {
      paymentId: payment.id,
      paymentIntentId: intent.id,
      paymentIntentClientSecret: intent.client_secret,
      stripeAccountId,
      merchantDisplayName: club.name,
      customerId,
      customerEphemeralKeySecret,
      customerSessionClientSecret,
      publishableKey,
      mode,
      amount,
      currency: assignment.fee.currency.toUpperCase(),
    };
  } catch (error) {
    if (payment.providerSessionId.startsWith("pending:")) {
      await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
    }
    throw error;
  }
}

export async function getClubStripeAccountStatus(clubId: string) {
  const mode = getModeOrThrow();
  const stripe = await getUncachableStripeClient();
  const [stored] = await db.select().from(clubDirectStripeAccounts).where(and(
    eq(clubDirectStripeAccounts.clubId, clubId),
    eq(clubDirectStripeAccounts.mode, mode),
  ));
  if (!stored) {
    const [legacy] = await db.select().from(clubStripeAccounts).where(and(
      eq(clubStripeAccounts.clubId, clubId),
      eq(clubStripeAccounts.mode, mode),
    ));
    return {
      connected: false,
      mode,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
      ready: false,
      reOnboardingRequired: Boolean(legacy),
    };
  }

  const remote = await stripe.accounts.retrieve(stored.stripeAccountId, {}, {
    apiVersion: DIRECT_ACCOUNT_API_VERSION,
  });
  const accountState = {
    chargesEnabled: remote.charges_enabled,
    payoutsEnabled: remote.payouts_enabled,
    detailsSubmitted: remote.details_submitted,
  };
  await db.update(clubDirectStripeAccounts).set({
    ...accountState,
    updatedAt: new Date(),
  }).where(and(
    eq(clubDirectStripeAccounts.clubId, clubId),
    eq(clubDirectStripeAccounts.mode, mode),
  ));
  return {
    connected: true,
    mode,
    ...accountState,
    ready: isDirectChargeAccount(remote)
      && accountState.chargesEnabled
      && accountState.payoutsEnabled,
    reOnboardingRequired: !isDirectChargeAccount(remote),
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
  let [stored] = await db.select().from(clubDirectStripeAccounts).where(and(
    eq(clubDirectStripeAccounts.clubId, input.clubId),
    eq(clubDirectStripeAccounts.mode, mode),
  ));

  if (!stored) {
    const account = await stripe.accounts.create({
      country: getConnectAccountCountry(),
      email: input.managerEmail,
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      controller: {
        fees: { payer: "account" },
        losses: { payments: "stripe" },
        requirement_collection: "stripe",
        stripe_dashboard: { type: "express" },
      },
      business_profile: {
        name: club.name,
        product_description: "Youth football club membership and participation fees.",
      },
      metadata: { teamHubClubId: input.clubId },
    }, {
      apiVersion: DIRECT_ACCOUNT_API_VERSION,
      idempotencyKey: `teamhub-direct-connect-${mode}-${input.clubId}`,
    });
    const [created] = await db.insert(clubDirectStripeAccounts).values({
      clubId: input.clubId,
      mode,
      stripeAccountId: account.id,
      chargesEnabled: account.charges_enabled,
      payoutsEnabled: account.payouts_enabled,
      detailsSubmitted: account.details_submitted,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: [clubDirectStripeAccounts.clubId, clubDirectStripeAccounts.mode],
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

  const remote = await stripe.accounts.retrieve(stored.stripeAccountId, {}, {
    apiVersion: DIRECT_ACCOUNT_API_VERSION,
  });
  if (!isDirectChargeAccount(remote)) throw new Error("CLUB_STRIPE_ACCOUNT_REONBOARDING_REQUIRED");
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
  stripeProcessingFeeAmount?: number;
}) {
  return db.transaction(async (tx: any) => {
    await tx.execute(sql`select id from payments where id = ${input.paymentId} for update`);
    const [payment] = await tx.select().from(payments).where(eq(payments.id, input.paymentId));
    const membershipMock = payment?.provider === "manual" && Boolean(payment.membershipSubscriptionId);
    const kitMock = payment?.provider === "manual" && Boolean(payment.kitOrderId);
    if (!payment || (payment.provider !== "stripe" && !membershipMock && !kitMock)) return null;
    if (!shouldFinalizePayment(payment.status)) {
      if (
        input.stripeProcessingFeeAmount !== undefined
        && payment.chargeType === "direct"
        && payment.stripeProcessingFeeAmount !== input.stripeProcessingFeeAmount
      ) {
        const [updated] = await tx.update(payments).set({
          stripeProcessingFeeAmount: input.stripeProcessingFeeAmount,
        }).where(eq(payments.id, payment.id)).returning();
        return updated;
      }
      return payment;
    }

    await tx.update(payments).set({
      status: "succeeded",
      providerPaymentId: input.providerPaymentId,
      receiptUrl: input.receiptUrl || payment.receiptUrl,
      ...(input.stripeProcessingFeeAmount !== undefined
        ? { stripeProcessingFeeAmount: input.stripeProcessingFeeAmount }
        : {}),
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
    } else if (payment.membershipSubscriptionId) {
      const allocations = await tx.select().from(membershipPaymentAllocations)
        .where(eq(membershipPaymentAllocations.paymentId, payment.id));
      for (const allocation of allocations) {
        if (allocation.appliedAt) continue;
        await tx.execute(sql`select id from membership_payment_schedule_items where id = ${allocation.scheduleItemId} for update`);
        const [item] = await tx.select().from(membershipPaymentScheduleItems)
          .where(eq(membershipPaymentScheduleItems.id, allocation.scheduleItemId));
        if (!item || item.status === "cancelled") continue;
        const amountPaidPence = Math.min(item.amountPence, item.amountPaidPence + allocation.amountPence);
        await tx.update(membershipPaymentScheduleItems).set({
          amountPaidPence,
          status: amountPaidPence >= item.amountPence ? "paid" : item.status === "overdue" ? "overdue" : "pending",
          lastFailureAt: null,
          lastFailureMessage: null,
          updatedAt: new Date(),
        }).where(eq(membershipPaymentScheduleItems.id, item.id));
        await tx.update(membershipPaymentAllocations).set({
          appliedAt: new Date(),
        }).where(eq(membershipPaymentAllocations.id, allocation.id));
      }
    } else if (payment.kitOrderId) {
      await tx.execute(sql`select id from kit_orders where id = ${payment.kitOrderId} for update`);
      const [order] = await tx.select().from(kitOrders).where(eq(kitOrders.id, payment.kitOrderId));
      if (order && order.paymentStatus === "pending_payment") {
        const lines = await tx.select().from(kitOrderLines).where(eq(kitOrderLines.orderId, order.id));
        for (const line of lines) {
          if (line.fulfilmentMode !== "stock" || !line.variantId) continue;
          await tx.execute(sql`select id from kit_catalogue_variants where id = ${line.variantId} for update`);
          const [variant] = await tx.select().from(kitCatalogueVariants).where(eq(kitCatalogueVariants.id, line.variantId));
          if (!variant) continue;
          const nextStock = Math.max(0, (variant.stockQuantity ?? 0) - line.quantity);
          await tx.update(kitCatalogueVariants).set({ stockQuantity: nextStock }).where(eq(kitCatalogueVariants.id, variant.id));
        }
        await tx.update(kitOrders).set({
          paymentStatus: "paid",
          fulfilmentStatus: "awaiting_fulfilment",
          amountPaidPence: payment.amount,
          paidAt: new Date(),
          updatedAt: new Date(),
        }).where(eq(kitOrders.id, order.id));
        await tx.insert(kitOrderStatusHistory).values({
          id: `khist_${randomUUID()}`,
          orderId: order.id,
          actorUserId: order.parentUserId,
          fromPaymentStatus: order.paymentStatus,
          toPaymentStatus: "paid",
          fromFulfilmentStatus: order.fulfilmentStatus,
          toFulfilmentStatus: "awaiting_fulfilment",
          note: "Verified payment recorded",
        });
      }
    }
    return payment;
  });
}

export async function applyStripeRefundTotal(input: {
  paymentIntentId: string;
  refundedAmount: number;
  refundIds?: string[];
  stripeAccountId?: string;
  stripeProcessingFeeAmount?: number;
}) {
  const [payment] = await db.select().from(payments).where(and(
    or(
      eq(payments.provider, "stripe"),
      and(eq(payments.provider, "manual"), sql`${payments.membershipSubscriptionId} is not null`),
      and(eq(payments.provider, "manual"), sql`${payments.kitOrderId} is not null`),
    ),
    ...(input.stripeAccountId ? [eq(payments.stripeAccountId, input.stripeAccountId)] : []),
    or(
      eq(payments.providerSessionId, input.paymentIntentId),
      eq(payments.providerPaymentId, input.paymentIntentId),
    ),
  ));
  if (!payment) return null;

  return db.transaction(async (tx: any) => {
    await tx.execute(sql`select id from payments where id = ${payment.id} for update`);
    const [current] = await tx.select().from(payments).where(eq(payments.id, payment.id));
    if (!current) return null;
    const refundLedger = calculateRefundLedger({
      amount: current.amount,
      previousRefundedAmount: current.refundedAmount,
      refundedAmount: input.refundedAmount,
      commissionBps: current.commissionBps,
      currentPlatformFeeAmount: current.platformFeeAmount,
      currentClubNetAmount: current.clubNetAmount,
    });
    if (!refundLedger) return current;

    await tx.update(payments).set({
      refundedAmount: refundLedger.refundedAmount,
      status: refundLedger.status,
      platformFeeAmount: refundLedger.platformFeeAmount,
      clubNetAmount: refundLedger.clubNetAmount,
      ...(input.stripeProcessingFeeAmount !== undefined
        ? { stripeProcessingFeeAmount: input.stripeProcessingFeeAmount }
        : {}),
    }).where(eq(payments.id, current.id));

    if (current.feeAssignmentId) {
      await tx.execute(sql`select id from fee_assignments where id = ${current.feeAssignmentId} for update`);
      const [assignment] = await tx.select().from(feeAssignments).where(eq(feeAssignments.id, current.feeAssignmentId));
      if (assignment) {
        const amountPaid = Math.max(0, assignment.amountPaid - refundLedger.refundDelta);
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
        const amountPaid = Math.max(0, assignment.amountPaid - refundLedger.refundDelta);
        await tx.update(memberFeeAssignments).set({
          amountPaid,
          status: assignment.status === "cancelled"
            ? "cancelled"
            : amountPaid === 0 ? "pending" : amountPaid < assignment.amountDue ? "partial" : "paid",
          paidAt: amountPaid >= assignment.amountDue ? assignment.paidAt : null,
        }).where(eq(memberFeeAssignments.id, assignment.id));
      }
    } else if (current.membershipSubscriptionId) {
      const allocations = await tx.select().from(membershipPaymentAllocations)
        .where(eq(membershipPaymentAllocations.paymentId, current.id));
      let remaining = refundLedger.refundDelta;
      for (const allocation of [...allocations].reverse()) {
        if (remaining <= 0) break;
        await tx.execute(sql`select id from membership_payment_schedule_items where id = ${allocation.scheduleItemId} for update`);
        const [item] = await tx.select().from(membershipPaymentScheduleItems)
          .where(eq(membershipPaymentScheduleItems.id, allocation.scheduleItemId));
        if (!item) continue;
        const take = Math.min(remaining, allocation.amountPence, item.amountPaidPence);
        if (take <= 0) continue;
        const amountPaidPence = item.amountPaidPence - take;
        await tx.update(membershipPaymentScheduleItems).set({
          amountPaidPence,
          status: item.status === "cancelled"
            ? "cancelled"
            : amountPaidPence >= item.amountPence
              ? "paid"
              : item.status === "overdue" ? "overdue" : "pending",
          updatedAt: new Date(),
        }).where(eq(membershipPaymentScheduleItems.id, item.id));
        remaining -= take;
      }
    } else if (current.kitOrderId && refundLedger.status === "refunded") {
      await tx.update(kitOrders).set({
        paymentStatus: "refunded",
        fulfilmentStatus: "cancelled",
        updatedAt: new Date(),
      }).where(eq(kitOrders.id, current.kitOrderId));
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
  if (payment.chargeType === "direct" && !payment.stripeAccountId) {
    throw new Error("STRIPE_DIRECT_ACCOUNT_MISSING");
  }
  const stripe = await getUncachableStripeClient();
  const accountRequestOptions = payment.chargeType === "direct" && payment.stripeAccountId
    ? directAccountOptions(payment.stripeAccountId)
    : {};
  const intent = await stripe.paymentIntents.retrieve(input.paymentIntentId, {
    expand: ["latest_charge.balance_transaction"],
  }, accountRequestOptions);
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
  const balanceTransaction = charge && typeof charge.balance_transaction === "object"
    ? charge.balance_transaction
    : null;
  if (payment.membershipSubscriptionId) {
    const { settleVerifiedMembershipPayment } = await import("../services/membershipPaymentService");
    return settleVerifiedMembershipPayment({
      paymentId: payment.id,
      providerPaymentId: intent.id,
      receiptUrl: charge ? charge.receipt_url : null,
      stripeProcessingFeeAmount: balanceTransaction?.fee,
    });
  }
  if (payment.kitOrderId) {
    const { settleVerifiedKitPayment } = await import("../services/kitShopService");
    return settleVerifiedKitPayment({
      paymentId: payment.id,
      providerPaymentId: intent.id,
      receiptUrl: charge ? charge.receipt_url : null,
      stripeProcessingFeeAmount: balanceTransaction?.fee,
    });
  }
  const finalized = await finalizeStripePayment({
    paymentId: payment.id,
    providerPaymentId: intent.id,
    receiptUrl: charge ? charge.receipt_url : null,
    stripeProcessingFeeAmount: balanceTransaction?.fee,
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
  if (!expandedIntent) throw new Error("PAYMENT_INTENT_MISSING");
  const charge = typeof expandedIntent.latest_charge === "object" ? expandedIntent.latest_charge : null;
  return finalizeStripePayment({
    paymentId: payment.id,
    providerPaymentId: intentId,
    receiptUrl: charge ? charge.receipt_url : null,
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
  const paymentIntentId = payment?.providerPaymentId?.startsWith("pi_")
    ? payment.providerPaymentId
    : payment?.providerSessionId.startsWith("pi_")
      ? payment.providerSessionId
      : null;
  if (!payment || payment.provider !== "stripe" || !paymentIntentId) {
    throw new Error("PAYMENT_NOT_REFUNDABLE");
  }
  if (payment.chargeType === "direct" && !payment.stripeAccountId) {
    throw new Error("STRIPE_DIRECT_ACCOUNT_MISSING");
  }
  const mode = getModeOrThrow();
  if (payment.paymentMode !== mode) throw new Error("PAYMENT_MODE_MISMATCH");
  const refundable = payment.amount - payment.refundedAmount;
  if (request.amount <= 0 || request.amount > refundable) throw new Error("REFUND_EXCEEDS_REMAINING");

  const stripe = await getUncachableStripeClient();
  const directCharge = payment.chargeType === "direct" && Boolean(payment.stripeAccountId);
  const refund = await stripe.refunds.create(buildStripeRefundParams({
    chargeType: directCharge ? "direct" : "destination",
    paymentIntentId,
    amount: request.amount,
    requestId: request.id,
  }), {
    ...(directCharge && payment.stripeAccountId
      ? directAccountOptions(payment.stripeAccountId)
      : {}),
    idempotencyKey: `teamhub-refund-${request.id}`,
  });
  if (refund.status === "failed" || refund.status === "canceled") {
    throw new Error("STRIPE_REFUND_FAILED");
  }

  if (refund.status === "succeeded") {
    await applyStripeRefundTotal({
      paymentIntentId,
      refundedAmount: payment.refundedAmount + request.amount,
      refundIds: [refund.id],
      ...(directCharge && payment.stripeAccountId ? { stripeAccountId: payment.stripeAccountId } : {}),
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
