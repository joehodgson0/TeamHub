import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import Stripe from "stripe";
import {
  membershipPaymentAllocations,
  membershipPaymentScheduleItems,
  membershipSavedPaymentMethods,
  membershipSubscriptions,
  payments,
  type MembershipPaymentScheduleItem,
  type PaymentMode,
} from "@shared/schema";
import {
  allocateMembershipPayment,
  canChargeSavedMembershipCard,
  firstInstalmentOutstandingPence,
  remainingSchedulePence,
} from "@shared/membership-payment-rules";
import { db } from "../db";
import { storage } from "../storage";
import { getEmailProvider } from "../email";
import { areMockPaymentsEnabled } from "../paymentEnvironment";
import {
  getStripeCredentials,
  getUncachableStripeClient,
} from "../stripeClient";
import {
  createOrGetConnectedStripeCustomer,
  directAccountOptions,
  finalizeStripePayment,
  getModeOrThrow,
  getRequiredPublicConfig,
  requireReadyDirectAccount,
} from "../payments/stripe-connect-service";
import {
  buildDirectPaymentIntentParams,
  calculateCommission,
  calculateMockPaymentOutcome,
} from "../payments/payment-rules";
import { canManageClub, loadActor } from "./clubAccess";

export class MembershipPaymentError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "MembershipPaymentError";
  }
}

function formatPounds(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

async function loadPayableSubscription(actorUserId: string, subscriptionId: string) {
  const [subscription] = await db.select().from(membershipSubscriptions)
    .where(eq(membershipSubscriptions.id, subscriptionId))
    .limit(1);
  if (!subscription) throw new MembershipPaymentError("Membership not found", 404);
  if (!(await storage.isPlayerGuardian(subscription.playerId, actorUserId))) {
    throw new MembershipPaymentError("You can only pay memberships for your own children", 403);
  }
  if (subscription.status === "cancelled") {
    throw new MembershipPaymentError("This membership is cancelled", 400);
  }
  const schedule = await db.select().from(membershipPaymentScheduleItems)
    .where(eq(membershipPaymentScheduleItems.subscriptionId, subscription.id));
  return { subscription, schedule };
}

function scheduleSnapshots(schedule: MembershipPaymentScheduleItem[]) {
  return schedule.map((item) => ({
    id: item.id,
    kind: item.kind,
    amountPence: item.amountPence,
    amountPaidPence: item.amountPaidPence,
    dueDate: item.dueDate,
    status: item.status,
  }));
}

async function createPendingMembershipPayment(input: {
  userId: string;
  subscriptionId: string;
  amount: number;
  commissionBps: number;
  stripeAccountId: string | null;
  chargeType: "direct" | null;
  provider: "stripe" | "manual";
  mode: PaymentMode;
  allocations: Array<{ scheduleItemId: string; amountPence: number }>;
}) {
  const id = `pay_${randomUUID()}`;
  const { platformFeeAmount, clubNetAmount } = calculateCommission(input.amount, input.commissionBps);
  return db.transaction(async (tx: any) => {
    await tx.execute(sql`
      select pg_advisory_xact_lock(hashtext(${`membership-payment:${input.mode}:${input.subscriptionId}`}))
    `);
    const [pending] = await tx.select().from(payments).where(and(
      eq(payments.membershipSubscriptionId, input.subscriptionId),
      eq(payments.provider, input.provider),
      eq(payments.paymentMode, input.mode),
      eq(payments.status, "pending"),
    )).limit(1);
    if (pending) {
      if (pending.amount !== input.amount) throw new MembershipPaymentError("PAYMENT_ALREADY_IN_PROGRESS", 409);
      return pending;
    }
    const [payment] = await tx.insert(payments).values({
      id,
      membershipSubscriptionId: input.subscriptionId,
      amount: input.amount,
      provider: input.provider,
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
    if (input.allocations.length > 0) {
      await tx.insert(membershipPaymentAllocations).values(
        input.allocations.map((allocation) => ({
          id: `mpal_${randomUUID()}`,
          paymentId: payment.id,
          scheduleItemId: allocation.scheduleItemId,
          amountPence: allocation.amountPence,
        })),
      );
    }
    return payment;
  });
}

async function sendMembershipReceipt(paymentId: string) {
  const payment = await storage.getPayment(paymentId);
  if (!payment?.membershipSubscriptionId || payment.status !== "succeeded") return;
  const [subscription] = await db.select().from(membershipSubscriptions)
    .where(eq(membershipSubscriptions.id, payment.membershipSubscriptionId));
  if (!subscription) return;
  const [player, club, payer] = await Promise.all([
    storage.getPlayer(subscription.playerId),
    storage.getClub(subscription.clubId),
    storage.getUser(payment.paidByUserId),
  ]);
  if (!payer?.email) return;
  const allocations = await db.select().from(membershipPaymentAllocations)
    .where(eq(membershipPaymentAllocations.paymentId, payment.id));
  const itemIds = allocations.map((row: { scheduleItemId: string }) => row.scheduleItemId);
  const items: MembershipPaymentScheduleItem[] = itemIds.length
    ? await db.select().from(membershipPaymentScheduleItems).where(inArray(membershipPaymentScheduleItems.id, itemIds))
    : [];
  const lines = items.map((item) => `- ${item.description}: ${formatPounds(item.amountPence)}`).join("\n");
  await getEmailProvider().sendEmail({
    to: payer.email,
    subject: `Receipt for ${player?.name || "your child"} · ${subscription.purchasedTitle}`,
    text: `Hi ${payer.firstName || "there"},\n\nWe received ${formatPounds(payment.amount)} for ${player?.name || "your child"} at ${club?.name || "the club"}.\nPackage: ${subscription.purchasedTitle}\n\n${lines}\n\nThanks,\nTeamHub`,
  });
}

export async function sendMembershipPaymentFailureAlert(paymentId: string, message: string) {
  const payment = await storage.getPayment(paymentId);
  if (!payment?.membershipSubscriptionId) return;
  const allocations = await db.select().from(membershipPaymentAllocations)
    .where(eq(membershipPaymentAllocations.paymentId, payment.id));
  const now = new Date();
  for (const allocation of allocations) {
    await db.update(membershipPaymentScheduleItems).set({
      lastFailureAt: now,
      lastFailureMessage: message.slice(0, 240),
      updatedAt: now,
    }).where(eq(membershipPaymentScheduleItems.id, allocation.scheduleItemId));
  }
  const [subscription] = await db.select().from(membershipSubscriptions)
    .where(eq(membershipSubscriptions.id, payment.membershipSubscriptionId));
  if (!subscription) return;
  const [player, payer] = await Promise.all([
    storage.getPlayer(subscription.playerId),
    storage.getUser(payment.paidByUserId),
  ]);
  if (payer?.email) {
    await getEmailProvider().sendEmail({
      to: payer.email,
      subject: `Payment failed for ${player?.name || "your child"}`,
      text: `Hi ${payer.firstName || "there"},\n\nA membership payment of ${formatPounds(payment.amount)} for ${player?.name || "your child"} (${subscription.purchasedTitle}) did not go through. The amount is still outstanding. Please try again from Memberships or Registration.\n\nThanks,\nTeamHub`,
    });
  }
}

export async function settleVerifiedMembershipPayment(input: {
  paymentId: string;
  providerPaymentId: string;
  receiptUrl?: string | null;
  stripeProcessingFeeAmount?: number;
}) {
  const before = await storage.getPayment(input.paymentId);
  await finalizeStripePayment({
    paymentId: input.paymentId,
    providerPaymentId: input.providerPaymentId,
    receiptUrl: input.receiptUrl,
    stripeProcessingFeeAmount: input.stripeProcessingFeeAmount,
  });
  const finalized = await storage.getPayment(input.paymentId);
  if (before && before.status !== "succeeded" && finalized?.status === "succeeded") {
    await sendMembershipReceipt(input.paymentId);
  }
  return finalized;
}

export async function createMembershipFirstInstalmentIntent(input: {
  userId: string;
  subscriptionId: string;
  amountPence?: number;
  saveForLater: boolean;
  consentToFutureCharges: boolean;
}) {
  const mode = getModeOrThrow();
  const credentials = await getStripeCredentials();
  const publishableKey = getRequiredPublicConfig(credentials);
  const stripe = new Stripe(credentials.secretKey);
  const { subscription, schedule } = await loadPayableSubscription(input.userId, input.subscriptionId);
  const outstanding = firstInstalmentOutstandingPence(scheduleSnapshots(schedule));
  if (outstanding <= 0) throw new MembershipPaymentError("NO_AMOUNT_DUE", 400);
  const amount = input.amountPence ?? outstanding;
  if (amount > outstanding) throw new MembershipPaymentError("AMOUNT_EXCEEDS_FIRST_INSTALMENT", 400);
  const allocation = allocateMembershipPayment({
    items: scheduleSnapshots(schedule),
    amountPence: amount,
    scope: "first_instalment",
  });
  if (allocation.allocatedPence !== amount) throw new MembershipPaymentError("AMOUNT_EXCEEDS_FIRST_INSTALMENT", 400);

  const stripeAccountId = await requireReadyDirectAccount(stripe, subscription.clubId, mode);
  const club = await storage.getClub(subscription.clubId);
  if (!club) throw new MembershipPaymentError("CLUB_NOT_FOUND", 404);
  const payment = await createPendingMembershipPayment({
    userId: input.userId,
    subscriptionId: subscription.id,
    amount,
    commissionBps: club.platformFeeBps || 0,
    stripeAccountId,
    chargeType: "direct",
    provider: "stripe",
    mode,
    allocations: allocation.allocations,
  });

  const saveCard = input.saveForLater && input.consentToFutureCharges;
  const customerId = saveCard
    ? await createOrGetConnectedStripeCustomer(stripe, input.userId, mode, stripeAccountId)
    : undefined;
  const { platformFeeAmount } = calculateCommission(amount, club.platformFeeBps || 0);
  const accountRequestOptions = directAccountOptions(stripeAccountId);
  const player = await storage.getPlayer(subscription.playerId);

  let intent: Stripe.PaymentIntent;
  if (payment.providerSessionId.startsWith("pi_")) {
    intent = await stripe.paymentIntents.retrieve(payment.providerSessionId, {}, accountRequestOptions);
    if (intent.status === "succeeded") {
      await settleVerifiedMembershipPayment({
        paymentId: payment.id,
        providerPaymentId: intent.id,
      });
      throw new MembershipPaymentError("FEE_ALREADY_PAID", 400);
    }
  } else {
    intent = await stripe.paymentIntents.create(buildDirectPaymentIntentParams({
      amount,
      currency: "gbp",
      customerId,
      receiptEmail: (await storage.getUser(input.userId))?.email || undefined,
      saveForLater: saveCard,
      platformFeeAmount,
      description: `${subscription.purchasedTitle} · ${player?.name || "Membership"} · ${club.name}`,
      metadata: {
        paymentRecordId: payment.id,
        membershipSubscriptionId: subscription.id,
        clubId: subscription.clubId,
        playerId: subscription.playerId,
        payerUserId: input.userId,
        paymentScope: "first_instalment",
      },
    }), {
      ...accountRequestOptions,
      idempotencyKey: `teamhub-membership-${payment.id}`,
    });
  }
  if (!intent.client_secret) throw new MembershipPaymentError("STRIPE_PAYMENT_INTENT_SECRET_MISSING", 500);
  await db.update(payments).set({
    providerSessionId: intent.id,
    providerPaymentId: intent.id,
  }).where(eq(payments.id, payment.id));

  if (saveCard && customerId) {
    await upsertSavedCardConsent({
      userId: input.userId,
      clubId: subscription.clubId,
      mode,
      stripeAccountId,
      stripeCustomerId: customerId,
      consentGranted: true,
    });
  }

  return {
    paymentId: payment.id,
    paymentIntentId: intent.id,
    paymentIntentClientSecret: intent.client_secret,
    stripeAccountId,
    merchantDisplayName: club.name,
    publishableKey,
    mode,
    amount,
    currency: "GBP",
  };
}

async function upsertSavedCardConsent(input: {
  userId: string;
  clubId: string;
  mode: PaymentMode;
  stripeAccountId: string;
  stripeCustomerId: string;
  consentGranted: boolean;
  stripePaymentMethodId?: string | null;
}) {
  const [existing] = await db.select().from(membershipSavedPaymentMethods).where(and(
    eq(membershipSavedPaymentMethods.userId, input.userId),
    eq(membershipSavedPaymentMethods.clubId, input.clubId),
    eq(membershipSavedPaymentMethods.mode, input.mode),
  ));
  const now = new Date();
  if (existing) {
    const [updated] = await db.update(membershipSavedPaymentMethods).set({
      stripeAccountId: input.stripeAccountId,
      stripeCustomerId: input.stripeCustomerId,
      stripePaymentMethodId: input.stripePaymentMethodId ?? existing.stripePaymentMethodId,
      consentGranted: input.consentGranted,
      consentedAt: input.consentGranted ? now : existing.consentedAt,
      revokedAt: input.consentGranted ? null : now,
      updatedAt: now,
    }).where(eq(membershipSavedPaymentMethods.id, existing.id)).returning();
    return updated;
  }
  const [created] = await db.insert(membershipSavedPaymentMethods).values({
    id: `msave_${randomUUID()}`,
    userId: input.userId,
    clubId: input.clubId,
    mode: input.mode,
    stripeAccountId: input.stripeAccountId,
    stripeCustomerId: input.stripeCustomerId,
    stripePaymentMethodId: input.stripePaymentMethodId || null,
    consentGranted: input.consentGranted,
    consentedAt: input.consentGranted ? now : null,
  }).returning();
  return created;
}

export async function createSavedCardSetup(input: {
  userId: string;
  clubId: string;
  consentToFutureCharges: true;
}) {
  if (input.consentToFutureCharges !== true) {
    throw new MembershipPaymentError("Saved cards require explicit consent", 400);
  }
  const children = await storage.getPlayersByParentId(input.userId);
  let allowed = false;
  for (const child of children) {
    const team = await storage.getTeam(child.teamId);
    if (team?.clubId === input.clubId) allowed = true;
  }
  if (!allowed) throw new MembershipPaymentError("You can only save a card for your own club", 403);

  const mode = getModeOrThrow();
  const stripe = await getUncachableStripeClient();
  const stripeAccountId = await requireReadyDirectAccount(stripe, input.clubId, mode);
  const customerId = await createOrGetConnectedStripeCustomer(stripe, input.userId, mode, stripeAccountId);
  const setupIntent = await stripe.setupIntents.create({
    customer: customerId,
    payment_method_types: ["card"],
    usage: "off_session",
    metadata: {
      teamHubUserId: input.userId,
      clubId: input.clubId,
    },
  }, directAccountOptions(stripeAccountId));
  await upsertSavedCardConsent({
    userId: input.userId,
    clubId: input.clubId,
    mode,
    stripeAccountId,
    stripeCustomerId: customerId,
    consentGranted: true,
  });
  const credentials = await getStripeCredentials();
  return {
    setupIntentId: setupIntent.id,
    setupIntentClientSecret: setupIntent.client_secret,
    stripeAccountId,
    publishableKey: credentials.publishableKey,
    mode,
  };
}

export async function confirmSavedCardSetup(input: {
  userId: string;
  clubId: string;
  setupIntentId: string;
}) {
  const mode = getModeOrThrow();
  const [saved] = await db.select().from(membershipSavedPaymentMethods).where(and(
    eq(membershipSavedPaymentMethods.userId, input.userId),
    eq(membershipSavedPaymentMethods.clubId, input.clubId),
    eq(membershipSavedPaymentMethods.mode, mode),
  ));
  if (!saved?.consentGranted) throw new MembershipPaymentError("Saved cards require explicit consent", 400);
  const stripe = await getUncachableStripeClient();
  const setupIntent = await stripe.setupIntents.retrieve(input.setupIntentId, {}, directAccountOptions(saved.stripeAccountId));
  if (setupIntent.customer !== saved.stripeCustomerId) {
    throw new MembershipPaymentError("Saved card confirmation did not match this account", 400);
  }
  if (setupIntent.status !== "succeeded") {
    throw new MembershipPaymentError("The card has not been saved yet", 400);
  }
  const paymentMethodId = typeof setupIntent.payment_method === "string"
    ? setupIntent.payment_method
    : setupIntent.payment_method?.id;
  if (!paymentMethodId) throw new MembershipPaymentError("No payment method was saved", 400);
  return upsertSavedCardConsent({
    userId: input.userId,
    clubId: input.clubId,
    mode,
    stripeAccountId: saved.stripeAccountId,
    stripeCustomerId: saved.stripeCustomerId,
    consentGranted: true,
    stripePaymentMethodId: paymentMethodId,
  });
}

export async function getSavedCardStatus(userId: string, clubId: string) {
  const mode = getModeOrThrow();
  const [saved] = await db.select().from(membershipSavedPaymentMethods).where(and(
    eq(membershipSavedPaymentMethods.userId, userId),
    eq(membershipSavedPaymentMethods.clubId, clubId),
    eq(membershipSavedPaymentMethods.mode, mode),
  ));
  return {
    consentGranted: Boolean(saved?.consentGranted && !saved.revokedAt),
    hasPaymentMethod: Boolean(saved?.stripePaymentMethodId),
    canCharge: canChargeSavedMembershipCard({
      consentGranted: Boolean(saved?.consentGranted),
      paymentMethodId: saved?.stripePaymentMethodId,
      revokedAt: saved?.revokedAt,
    }),
  };
}

export async function processMockMembershipPayment(input: {
  userId: string;
  subscriptionId: string;
  outcome: "success" | "failure";
  amountPence?: number;
}) {
  if (!areMockPaymentsEnabled()) {
    throw new MembershipPaymentError("Mock payments are not available", 403);
  }
  const { subscription, schedule } = await loadPayableSubscription(input.userId, input.subscriptionId);
  const outstanding = firstInstalmentOutstandingPence(scheduleSnapshots(schedule));
  if (outstanding <= 0) throw new MembershipPaymentError("NO_AMOUNT_DUE", 400);
  const amount = input.amountPence ?? outstanding;
  if (amount > outstanding) throw new MembershipPaymentError("AMOUNT_EXCEEDS_FIRST_INSTALMENT", 400);
  const allocation = allocateMembershipPayment({
    items: scheduleSnapshots(schedule),
    amountPence: amount,
    scope: "first_instalment",
  });
  const club = await storage.getClub(subscription.clubId);
  const payment = await createPendingMembershipPayment({
    userId: input.userId,
    subscriptionId: subscription.id,
    amount,
    commissionBps: club?.platformFeeBps || 0,
    stripeAccountId: null,
    chargeType: null,
    provider: "manual",
    mode: "test",
    allocations: allocation.allocations,
  });
  const outcome = calculateMockPaymentOutcome({
    amount,
    outcome: input.outcome,
    commissionBps: club?.platformFeeBps || 0,
  });
  if (outcome.status === "failed") {
    await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
    await sendMembershipPaymentFailureAlert(payment.id, "The test payment was declined.");
    return { ...payment, status: "failed" };
  }
  await db.update(payments).set({
    provider: "manual",
    commissionBps: outcome.commissionBps,
    platformFeeAmount: outcome.platformFeeAmount,
    clubNetAmount: outcome.clubNetAmount,
  }).where(eq(payments.id, payment.id));
  return settleVerifiedMembershipPayment({
    paymentId: payment.id,
    providerPaymentId: `mock_${payment.id}`,
  });
}

export async function collectDueMembershipInstalments(input: {
  actorUserId?: string;
  clubId?: string;
  asOf?: Date;
}) {
  if (input.actorUserId) {
    const actor = await loadActor(input.actorUserId);
    if (input.clubId) {
      if (!(await canManageClub(input.actorUserId, input.clubId))) {
        throw new MembershipPaymentError("Only club staff can collect due instalments", 403);
      }
    } else if (!actor?.roles?.includes("admin")) {
      throw new MembershipPaymentError("Admin access required", 403);
    }
  }

  const asOf = input.asOf ?? new Date();
  const dueItems = await db.select().from(membershipPaymentScheduleItems);
  const outstanding = dueItems.filter((item: MembershipPaymentScheduleItem) => (
    remainingSchedulePence(item) > 0
    && new Date(item.dueDate).getTime() <= asOf.getTime()
    && (!input.clubId || item.clubId === input.clubId)
  ));
  const bySubscription = new Map<string, MembershipPaymentScheduleItem[]>();
  for (const item of outstanding) {
    const list = bySubscription.get(item.subscriptionId) || [];
    list.push(item);
    bySubscription.set(item.subscriptionId, list);
  }

  let charged = 0;
  let skippedNoConsent = 0;
  let failed = 0;
  const mode = (() => {
    try {
      return getModeOrThrow();
    } catch {
      return "test" as PaymentMode;
    }
  })();

  for (const [subscriptionId, items] of bySubscription) {
    const [subscription] = await db.select().from(membershipSubscriptions)
      .where(eq(membershipSubscriptions.id, subscriptionId));
    if (!subscription || subscription.status === "cancelled" || subscription.status === "paused") continue;
    const [saved] = await db.select().from(membershipSavedPaymentMethods).where(and(
      eq(membershipSavedPaymentMethods.userId, subscription.parentUserId),
      eq(membershipSavedPaymentMethods.clubId, subscription.clubId),
      eq(membershipSavedPaymentMethods.mode, mode),
    ));
    if (!canChargeSavedMembershipCard({
      consentGranted: Boolean(saved?.consentGranted),
      paymentMethodId: saved?.stripePaymentMethodId,
      revokedAt: saved?.revokedAt,
    })) {
      skippedNoConsent += 1;
      continue;
    }

    const schedule = await db.select().from(membershipPaymentScheduleItems)
      .where(eq(membershipPaymentScheduleItems.subscriptionId, subscriptionId));
    const amount = items.reduce((sum, item) => sum + remainingSchedulePence(item), 0);
    const allocation = allocateMembershipPayment({
      items: scheduleSnapshots(schedule),
      amountPence: amount,
      scope: "due",
      asOf,
    });
    if (allocation.allocatedPence <= 0) continue;

    try {
      const stripe = await getUncachableStripeClient();
      const club = await storage.getClub(subscription.clubId);
      const payment = await createPendingMembershipPayment({
        userId: subscription.parentUserId,
        subscriptionId,
        amount: allocation.allocatedPence,
        commissionBps: club?.platformFeeBps || 0,
        stripeAccountId: saved!.stripeAccountId,
        chargeType: "direct",
        provider: "stripe",
        mode,
        allocations: allocation.allocations,
      });
      const { platformFeeAmount } = calculateCommission(allocation.allocatedPence, club?.platformFeeBps || 0);
      const intent = await stripe.paymentIntents.create({
        ...buildDirectPaymentIntentParams({
          amount: allocation.allocatedPence,
          currency: "gbp",
          customerId: saved!.stripeCustomerId,
          saveForLater: false,
          platformFeeAmount,
          description: `${subscription.purchasedTitle} instalment`,
          metadata: {
            paymentRecordId: payment.id,
            membershipSubscriptionId: subscription.id,
            clubId: subscription.clubId,
            playerId: subscription.playerId,
            payerUserId: subscription.parentUserId,
            paymentScope: "due",
          },
        }),
        payment_method: saved!.stripePaymentMethodId!,
        off_session: true,
        confirm: true,
      }, {
        ...directAccountOptions(saved!.stripeAccountId),
        idempotencyKey: `teamhub-membership-due-${payment.id}`,
      });
      await db.update(payments).set({
        providerSessionId: intent.id,
        providerPaymentId: intent.id,
      }).where(eq(payments.id, payment.id));
      if (intent.status === "succeeded") {
        await settleVerifiedMembershipPayment({
          paymentId: payment.id,
          providerPaymentId: intent.id,
        });
        charged += 1;
      } else {
        await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
        await sendMembershipPaymentFailureAlert(payment.id, "The saved card could not be charged.");
        failed += 1;
      }
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : "Saved card collection failed";
      const pending = await db.select().from(payments).where(and(
        eq(payments.membershipSubscriptionId, subscriptionId),
        eq(payments.status, "pending"),
      ));
      for (const payment of pending) {
        await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
        await sendMembershipPaymentFailureAlert(payment.id, message);
      }
    }
  }

  return { charged, skippedNoConsent, failed, considered: bySubscription.size };
}

export async function listParentMembershipPayments(userId: string) {
  const rows = await db.select().from(payments).where(eq(payments.paidByUserId, userId));
  const membershipPayments = rows.filter((payment: typeof payments.$inferSelect) => payment.membershipSubscriptionId);
  const result = [];
  for (const payment of membershipPayments) {
    const [subscription] = await db.select().from(membershipSubscriptions)
      .where(eq(membershipSubscriptions.id, payment.membershipSubscriptionId!));
    const player = subscription ? await storage.getPlayer(subscription.playerId) : undefined;
    const club = subscription ? await storage.getClub(subscription.clubId) : undefined;
    result.push({
      ...payment,
      feeName: subscription?.purchasedTitle || "Membership payment",
      playerName: player?.name || "Unknown",
      clubName: club?.name || "Club",
      packageTitle: subscription?.purchasedTitle || null,
    });
  }
  return result;
}

export async function listClubMembershipPaymentFailures(clubId: string) {
  const items = await db.select().from(membershipPaymentScheduleItems).where(and(
    eq(membershipPaymentScheduleItems.clubId, clubId),
  ));
  const failed = items.filter((item: MembershipPaymentScheduleItem) => item.lastFailureAt && remainingSchedulePence(item) > 0);
  const result = [];
  for (const item of failed) {
    const player = await storage.getPlayer(item.playerId);
    result.push({
      scheduleItemId: item.id,
      playerId: item.playerId,
      playerName: player?.name || "Player",
      description: item.description,
      outstandingPence: remainingSchedulePence(item),
      lastFailureAt: item.lastFailureAt,
      lastFailureMessage: item.lastFailureMessage,
      href: `/memberships?playerId=${encodeURIComponent(item.playerId)}`,
    });
  }
  return result;
}

export async function applyVerifiedMembershipRefundForTests(input: {
  paymentId: string;
  refundedAmount: number;
}) {
  const payment = await storage.getPayment(input.paymentId);
  if (!payment?.providerPaymentId && !payment?.providerSessionId) return null;
  const { applyStripeRefundTotal } = await import("../payments/stripe-connect-service");
  return applyStripeRefundTotal({
    paymentIntentId: payment.providerPaymentId || payment.providerSessionId,
    refundedAmount: input.refundedAmount,
  });
}
