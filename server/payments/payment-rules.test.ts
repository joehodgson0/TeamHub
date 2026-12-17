import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDirectPaymentIntentParams,
  buildStripeRefundParams,
  calculateCommission,
  calculateMockPaymentOutcome,
  calculateRefundLedger,
  isAuthorizedFeePayer,
  paymentIntentWebhookOutcome,
  shouldFinalizePayment,
} from "./payment-rules.ts";

test("direct-charge intent sends the TeamHub fee without destination transfers", () => {
  const params = buildDirectPaymentIntentParams({
    amount: 3_500,
    currency: "gbp",
    customerId: "cus_connected",
    receiptEmail: "parent@example.test",
    saveForLater: true,
    platformFeeAmount: 140,
    description: "Season fee · Club",
    metadata: { paymentRecordId: "pay_test", clubId: "club_test" },
  });
  assert.equal(params.amount, 3_500);
  assert.equal(params.application_fee_amount, 140);
  assert.equal(params.customer, "cus_connected");
  assert.equal(params.setup_future_usage, "off_session");
  assert.equal("transfer_data" in params, false);
});

test("direct-charge PaymentIntents omit application fees when commission is zero", () => {
  const params = buildDirectPaymentIntentParams({
    amount: 3_500,
    currency: "gbp",
    saveForLater: false,
    platformFeeAmount: 0,
    description: "Season fee · Club",
    metadata: { paymentRecordId: "pay_test" },
  });
  assert.equal("application_fee_amount" in params, false);
  assert.equal("customer" in params, false);
  assert.equal("setup_future_usage" in params, false);
});

test("direct and legacy destination refunds use their matching Stripe transfer behavior", () => {
  const direct = buildStripeRefundParams({
    chargeType: "direct",
    paymentIntentId: "pi_direct",
    amount: 1_000,
    requestId: "refund_direct",
  });
  assert.equal(direct.refund_application_fee, true);
  assert.equal("reverse_transfer" in direct, false);

  const destination = buildStripeRefundParams({
    chargeType: "destination",
    paymentIntentId: "pi_destination",
    amount: 1_000,
    requestId: "refund_destination",
  });
  assert.equal(destination.refund_application_fee, true);
  assert.equal(destination.reverse_transfer, true);
});

test("splits fee amounts using integer minor units and allows a zero commission", () => {
  assert.deepEqual(calculateCommission(10_000, 500), {
    platformFeeAmount: 500,
    clubNetAmount: 9_500,
  });
  assert.deepEqual(calculateCommission(10_000, 0), {
    platformFeeAmount: 0,
    clubNetAmount: 10_000,
  });
  assert.deepEqual(calculateCommission(100, 20_000), {
    platformFeeAmount: 100,
    clubNetAmount: 0,
  });
});

test("maps Stripe success and failure events to the correct payment outcome", () => {
  assert.equal(paymentIntentWebhookOutcome("payment_intent.succeeded"), "succeeded");
  assert.equal(paymentIntentWebhookOutcome("payment_intent.payment_failed"), "failed");
  assert.equal(paymentIntentWebhookOutcome("payment_intent.canceled"), "failed");
  assert.equal(paymentIntentWebhookOutcome("account.updated"), "ignored");
});

test("simulates successful and failed test payments without attributing failed money", () => {
  assert.deepEqual(calculateMockPaymentOutcome({
    amount: 2_000,
    outcome: "success",
    commissionBps: 500,
  }), {
    status: "succeeded",
    commissionBps: 500,
    platformFeeAmount: 100,
    clubNetAmount: 1_900,
  });
  assert.deepEqual(calculateMockPaymentOutcome({
    amount: 2_000,
    outcome: "failure",
    commissionBps: 500,
  }), {
    status: "failed",
    commissionBps: 0,
    platformFeeAmount: 0,
    clubNetAmount: 0,
  });
});

test("does not apply a replayed success event after a payment or refund is finalized", () => {
  assert.equal(shouldFinalizePayment("pending"), true);
  assert.equal(shouldFinalizePayment("failed"), true);
  assert.equal(shouldFinalizePayment("succeeded"), false);
  assert.equal(shouldFinalizePayment("partially_refunded"), false);
  assert.equal(shouldFinalizePayment("refunded"), false);
});

test("authorizes a parent only for their dependent and a member only for their own fee", () => {
  assert.equal(isAuthorizedFeePayer({
    kind: "player",
    requestedUserId: "parent-1",
    isGuardian: true,
  }), true);
  assert.equal(isAuthorizedFeePayer({
    kind: "player",
    requestedUserId: "parent-2",
    isGuardian: false,
  }), false);
  assert.equal(isAuthorizedFeePayer({
    kind: "member",
    requestedUserId: "coach-1",
    assignmentOwnerUserId: "coach-1",
  }), true);
  assert.equal(isAuthorizedFeePayer({
    kind: "member",
    requestedUserId: "coach-2",
    assignmentOwnerUserId: "coach-1",
  }), false);
});

test("tracks partial and full refunds without double-counting a repeated webhook", () => {
  const partial = calculateRefundLedger({
    amount: 10_000,
    previousRefundedAmount: 0,
    refundedAmount: 2_500,
    commissionBps: 500,
    currentPlatformFeeAmount: 500,
    currentClubNetAmount: 9_500,
  });
  assert.deepEqual(partial, {
    refundedAmount: 2_500,
    refundDelta: 2_500,
    status: "partially_refunded",
    platformFeeAmount: 375,
    clubNetAmount: 7_125,
  });

  const full = calculateRefundLedger({
    amount: 10_000,
    previousRefundedAmount: partial!.refundedAmount,
    refundedAmount: 10_000,
    commissionBps: 500,
    currentPlatformFeeAmount: partial!.platformFeeAmount,
    currentClubNetAmount: partial!.clubNetAmount,
  });
  assert.deepEqual(full, {
    refundedAmount: 10_000,
    refundDelta: 7_500,
    status: "refunded",
    platformFeeAmount: 0,
    clubNetAmount: 0,
  });
  assert.equal(calculateRefundLedger({
    amount: 10_000,
    previousRefundedAmount: 10_000,
    refundedAmount: 10_000,
    commissionBps: 500,
    currentPlatformFeeAmount: 0,
    currentClubNetAmount: 0,
  }), null);
});
