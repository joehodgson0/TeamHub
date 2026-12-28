export type MembershipScheduleSnapshot = {
  kind: string;
  status: string;
  amountPence: number;
};

export type UnifiedPaymentState = {
  source: "membership" | "legacy_fees" | "none";
  hasPaymentSchedule: boolean;
  initialPaymentPaid: boolean;
  pendingBalancePence: number;
  packageTitle: string | null;
};

export function unifyRegistrationPaymentState(input: {
  membership: {
    title: string;
    schedule: MembershipScheduleSnapshot[];
  } | null;
  legacyHasSchedule: boolean;
  legacyInitialPaid: boolean;
  legacyPendingBalancePence: number;
}): UnifiedPaymentState {
  if (input.membership) {
    const pendingBalancePence = input.membership.schedule
      .filter((item) => item.status === "pending" || item.status === "overdue")
      .reduce((sum, item) => sum + item.amountPence, 0);
    const initial = input.membership.schedule.find((item) => item.kind === "initial");
    return {
      source: "membership",
      hasPaymentSchedule: input.membership.schedule.length > 0,
      initialPaymentPaid: !initial || initial.status === "paid",
      pendingBalancePence,
      packageTitle: input.membership.title,
    };
  }

  if (input.legacyHasSchedule) {
    return {
      source: "legacy_fees",
      hasPaymentSchedule: true,
      initialPaymentPaid: input.legacyInitialPaid,
      pendingBalancePence: input.legacyPendingBalancePence,
      packageTitle: null,
    };
  }

  return {
    source: "none",
    hasPaymentSchedule: false,
    initialPaymentPaid: false,
    pendingBalancePence: 0,
    packageTitle: null,
  };
}
