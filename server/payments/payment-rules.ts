export type PaymentLedgerStatus =
  | "pending"
  | "succeeded"
  | "failed"
  | "partially_refunded"
  | "refunded"
  | "cancelled";

export type StripeChargeType = "direct" | "destination";

export function buildDirectPaymentIntentParams(input: {
  amount: number;
  currency: string;
  customerId?: string;
  receiptEmail?: string;
  saveForLater: boolean;
  platformFeeAmount: number;
  description: string;
  metadata: Record<string, string>;
}) {
  return {
    amount: input.amount,
    currency: input.currency,
    ...(input.customerId ? { customer: input.customerId } : {}),
    ...(input.receiptEmail ? { receipt_email: input.receiptEmail } : {}),
    payment_method_types: ["card"],
    ...(input.saveForLater ? { setup_future_usage: "off_session" as const } : {}),
    ...(input.platformFeeAmount > 0 ? { application_fee_amount: input.platformFeeAmount } : {}),
    description: input.description,
    metadata: input.metadata,
  };
}

export function buildStripeRefundParams(input: {
  chargeType: StripeChargeType;
  paymentIntentId: string;
  amount: number;
  requestId: string;
}) {
  return {
    payment_intent: input.paymentIntentId,
    amount: input.amount,
    refund_application_fee: true,
    ...(input.chargeType === "destination" ? { reverse_transfer: true } : {}),
    metadata: { teamHubRefundRequestId: input.requestId },
  };
}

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

export function calculateMockPaymentOutcome(input: {
  amount: number;
  outcome: "success" | "failure";
  commissionBps: number;
}) {
  if (input.outcome === "failure") {
    return {
      status: "failed" as const,
      commissionBps: 0,
      platformFeeAmount: 0,
      clubNetAmount: 0,
    };
  }
  return {
    status: "succeeded" as const,
    commissionBps: input.commissionBps,
    ...calculateCommission(input.amount, input.commissionBps),
  };
}

export function isAuthorizedFeePayer(input: {
  kind: "player" | "member";
  requestedUserId: string;
  assignmentOwnerUserId?: string | null;
  isGuardian?: boolean;
}): boolean {
  return input.kind === "member"
    ? input.assignmentOwnerUserId === input.requestedUserId
    : input.isGuardian === true;
}

export function paymentIntentWebhookOutcome(
  eventType: string,
): "succeeded" | "failed" | "ignored" {
  if (eventType === "payment_intent.succeeded") return "succeeded";
  if (eventType === "payment_intent.payment_failed" || eventType === "payment_intent.canceled") {
    return "failed";
  }
  return "ignored";
}

export function shouldFinalizePayment(status: PaymentLedgerStatus): boolean {
  return status !== "succeeded" && status !== "partially_refunded" && status !== "refunded";
}

export function calculateRefundLedger(input: {
  amount: number;
  previousRefundedAmount: number;
  refundedAmount: number;
  commissionBps: number;
  currentPlatformFeeAmount: number;
  currentClubNetAmount: number;
}) {
  const amount = Math.max(0, input.amount);
  if (amount === 0) return null;
  const refundedAmount = Math.min(amount, Math.max(0, input.refundedAmount));
  const refundDelta = refundedAmount - input.previousRefundedAmount;
  if (refundDelta <= 0) return null;

  const originalCommission = calculateCommission(amount, input.commissionBps).platformFeeAmount;
  const remainingCommission = Math.max(
    0,
    originalCommission - Math.round((originalCommission * refundedAmount) / amount),
  );
  const commissionReturned = Math.max(0, input.currentPlatformFeeAmount - remainingCommission);

  return {
    refundedAmount,
    refundDelta,
    status: refundedAmount >= amount ? "refunded" as const : "partially_refunded" as const,
    platformFeeAmount: remainingCommission,
    clubNetAmount: Math.max(0, input.currentClubNetAmount - refundDelta + commissionReturned),
  };
}
