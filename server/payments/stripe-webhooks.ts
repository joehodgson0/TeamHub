import { and, eq } from "drizzle-orm";
import Stripe from "stripe";
import { clubDirectStripeAccounts, clubStripeAccounts, payments } from "@shared/schema";
import { db } from "../db";
import {
  getConfiguredStripeMode,
  getStripeConnectWebhookSecret,
  getStripeSync,
  getUncachableStripeClient,
} from "../stripeClient";
import { applyStripeRefundTotal, finalizeStripePayment } from "./stripe-connect-service";
import { sendMembershipPaymentFailureAlert, settleVerifiedMembershipPayment } from "../services/membershipPaymentService";
import { settleVerifiedKitPayment } from "../services/kitShopService";
import { paymentIntentWebhookOutcome } from "./payment-rules";

async function markPaymentFailed(paymentId?: string, stripeAccountId?: string) {
  if (!paymentId) return;
  await db.update(payments).set({ status: "failed" }).where(and(
    eq(payments.id, paymentId),
    eq(payments.provider, "stripe"),
    eq(payments.status, "pending"),
    ...(stripeAccountId ? [eq(payments.stripeAccountId, stripeAccountId)] : []),
  ));
}

async function paymentReceiptUrl(stripe: Stripe, paymentIntentId: string): Promise<string | null> {
  try {
    const intent = await stripe.paymentIntents.retrieve(paymentIntentId, {
      expand: ["latest_charge"],
    });
    const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
    return charge ? charge.receipt_url : null;
  } catch {
    return null;
  }
}

export async function processStripeWebhook(payload: Buffer, signature: string) {
  if (!Buffer.isBuffer(payload)) throw new Error("STRIPE_WEBHOOK_BODY_MUST_BE_RAW");
  const mode = getConfiguredStripeMode();
  if (mode === "disabled") throw new Error("STRIPE_PAYMENTS_DISABLED");

  const stripeSync = await getStripeSync();
  await stripeSync.processWebhook(payload, signature);
  const event = JSON.parse(payload.toString("utf8")) as Stripe.Event;
  const stripe = await getUncachableStripeClient();
  if (event.livemode !== (mode === "live")) {
    throw new Error("STRIPE_WEBHOOK_MODE_MISMATCH");
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== "paid") break;
      const paymentId = session.metadata?.paymentRecordId;
      const paymentIntent = session.payment_intent;
      const paymentIntentId = typeof paymentIntent === "string" ? paymentIntent : paymentIntent?.id;
      if (paymentId && paymentIntentId) {
        await finalizeStripePayment({
          paymentId,
          providerPaymentId: paymentIntentId,
          receiptUrl: await paymentReceiptUrl(stripe, paymentIntentId),
        });
      }
      break;
    }
    case "checkout.session.expired": {
      const session = event.data.object as Stripe.Checkout.Session;
      await markPaymentFailed(session.metadata?.paymentRecordId);
      break;
    }
    case "payment_intent.succeeded":
    case "payment_intent.payment_failed":
    case "payment_intent.canceled": {
      const intent = event.data.object as Stripe.PaymentIntent;
      const outcome = paymentIntentWebhookOutcome(event.type);
      if (!intent.metadata.paymentRecordId) break;
      if (outcome === "succeeded") {
        await finalizeStripePayment({
          paymentId: intent.metadata.paymentRecordId,
          providerPaymentId: intent.id,
          receiptUrl: await paymentReceiptUrl(stripe, intent.id),
        });
      } else if (outcome === "failed") {
        await markPaymentFailed(intent.metadata.paymentRecordId);
      }
      break;
    }
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const paymentIntentId = typeof charge.payment_intent === "string"
        ? charge.payment_intent
        : charge.payment_intent?.id;
      if (paymentIntentId) {
        await applyStripeRefundTotal({
          paymentIntentId,
          refundedAmount: charge.amount_refunded,
          refundIds: charge.refunds?.data?.map((refund) => refund.id),
        });
      }
      break;
    }
    case "refund.updated": {
      const refund = event.data.object as Stripe.Refund;
      if (refund.status !== "succeeded") break;
      const paymentIntentId = typeof refund.payment_intent === "string"
        ? refund.payment_intent
        : refund.payment_intent?.id;
      if (!paymentIntentId) break;
      const intent = await stripe.paymentIntents.retrieve(paymentIntentId, {
        expand: ["latest_charge"],
      });
      const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
      if (charge) {
        await applyStripeRefundTotal({
          paymentIntentId,
          refundedAmount: charge.amount_refunded,
          refundIds: [refund.id],
        });
      }
      break;
    }
    case "account.updated": {
      const account = event.data.object as Stripe.Account;
      await db.update(clubStripeAccounts).set({
        chargesEnabled: account.charges_enabled,
        payoutsEnabled: account.payouts_enabled,
        detailsSubmitted: account.details_submitted,
        updatedAt: new Date(),
      }).where(and(
        eq(clubStripeAccounts.stripeAccountId, account.id),
        eq(clubStripeAccounts.mode, mode),
      ));
      break;
    }
    default:
      // Stripe sends account-level events unrelated to TeamHub's fee ledger.
      break;
  }

  return { received: true, eventType: event.type };
}

async function directPaymentChargeDetails(
  stripe: Stripe,
  paymentIntentId: string,
  stripeAccountId: string,
) {
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, {
    expand: ["latest_charge.balance_transaction"],
  }, { stripeAccount: stripeAccountId });
  const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  const balanceTransaction = charge && typeof charge.balance_transaction === "object"
    ? charge.balance_transaction
    : null;
  return {
    receiptUrl: charge?.receipt_url || null,
    stripeProcessingFeeAmount: balanceTransaction?.fee,
    refundedAmount: charge?.amount_refunded,
    refundIds: charge?.refunds?.data?.map((refund) => refund.id),
  };
}

export async function processStripeConnectWebhook(payload: Buffer, signature: string) {
  if (!Buffer.isBuffer(payload)) throw new Error("STRIPE_WEBHOOK_BODY_MUST_BE_RAW");
  const mode = getConfiguredStripeMode();
  if (mode === "disabled") throw new Error("STRIPE_PAYMENTS_DISABLED");
  const webhookSecret = getStripeConnectWebhookSecret(mode);
  if (!webhookSecret) throw new Error("STRIPE_CONNECT_WEBHOOK_SECRET_MISSING");

  const stripe = await getUncachableStripeClient();
  const event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  if (event.livemode !== (mode === "live")) {
    throw new Error("STRIPE_WEBHOOK_MODE_MISMATCH");
  }
  const stripeAccountId = event.account || undefined;

  switch (event.type) {
    case "payment_intent.succeeded":
    case "payment_intent.payment_failed":
    case "payment_intent.canceled": {
      const intent = event.data.object as Stripe.PaymentIntent;
      const paymentId = intent.metadata.paymentRecordId;
      if (!paymentId || !stripeAccountId) break;
      const [payment] = await db.select().from(payments).where(and(
        eq(payments.id, paymentId),
        eq(payments.provider, "stripe"),
        eq(payments.chargeType, "direct"),
        eq(payments.stripeAccountId, stripeAccountId),
        eq(payments.paymentMode, mode),
      ));
      if (!payment) break;

      const outcome = paymentIntentWebhookOutcome(event.type);
      if (outcome === "succeeded") {
        const charge = await directPaymentChargeDetails(stripe, intent.id, stripeAccountId);
        if (payment.membershipSubscriptionId) {
          await settleVerifiedMembershipPayment({
            paymentId,
            providerPaymentId: intent.id,
            receiptUrl: charge.receiptUrl,
            stripeProcessingFeeAmount: charge.stripeProcessingFeeAmount,
          });
        } else if (payment.kitOrderId) {
          await settleVerifiedKitPayment({
            paymentId,
            providerPaymentId: intent.id,
            receiptUrl: charge.receiptUrl,
            stripeProcessingFeeAmount: charge.stripeProcessingFeeAmount,
          });
        } else {
          await finalizeStripePayment({
            paymentId,
            providerPaymentId: intent.id,
            receiptUrl: charge.receiptUrl,
            stripeProcessingFeeAmount: charge.stripeProcessingFeeAmount,
          });
        }
      } else if (outcome === "failed") {
        await markPaymentFailed(paymentId, stripeAccountId);
        if (payment.membershipSubscriptionId) {
          await sendMembershipPaymentFailureAlert(paymentId, "The card payment did not complete.");
        }
      }
      break;
    }
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const paymentIntentId = typeof charge.payment_intent === "string"
        ? charge.payment_intent
        : charge.payment_intent?.id;
      if (paymentIntentId && stripeAccountId) {
        const details = await directPaymentChargeDetails(stripe, paymentIntentId, stripeAccountId);
        await applyStripeRefundTotal({
          paymentIntentId,
          refundedAmount: charge.amount_refunded,
          refundIds: charge.refunds?.data?.map((refund) => refund.id),
          stripeAccountId,
          stripeProcessingFeeAmount: details.stripeProcessingFeeAmount,
        });
      }
      break;
    }
    case "refund.updated": {
      const refund = event.data.object as Stripe.Refund;
      if (refund.status !== "succeeded" || !stripeAccountId) break;
      const paymentIntentId = typeof refund.payment_intent === "string"
        ? refund.payment_intent
        : refund.payment_intent?.id;
      if (!paymentIntentId) break;
      const charge = await directPaymentChargeDetails(stripe, paymentIntentId, stripeAccountId);
      if (charge.refundedAmount !== undefined) {
        await applyStripeRefundTotal({
          paymentIntentId,
          refundedAmount: charge.refundedAmount,
          refundIds: charge.refundIds || [refund.id],
          stripeAccountId,
          stripeProcessingFeeAmount: charge.stripeProcessingFeeAmount,
        });
      }
      break;
    }
    case "account.updated": {
      const account = event.data.object as Stripe.Account;
      await db.update(clubDirectStripeAccounts).set({
        chargesEnabled: account.charges_enabled,
        payoutsEnabled: account.payouts_enabled,
        detailsSubmitted: account.details_submitted,
        updatedAt: new Date(),
      }).where(eq(clubDirectStripeAccounts.stripeAccountId, account.id));
      await db.update(clubStripeAccounts).set({
        chargesEnabled: account.charges_enabled,
        payoutsEnabled: account.payouts_enabled,
        detailsSubmitted: account.details_submitted,
        updatedAt: new Date(),
      }).where(eq(clubStripeAccounts.stripeAccountId, account.id));
      break;
    }
    case "account.application.deauthorized": {
      if (!stripeAccountId) break;
      await db.update(clubDirectStripeAccounts).set({
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: false,
        updatedAt: new Date(),
      }).where(eq(clubDirectStripeAccounts.stripeAccountId, stripeAccountId));
      await db.update(clubStripeAccounts).set({
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: false,
        updatedAt: new Date(),
      }).where(eq(clubStripeAccounts.stripeAccountId, stripeAccountId));
      break;
    }
    default:
      break;
  }

  return { received: true, eventType: event.type };
}
