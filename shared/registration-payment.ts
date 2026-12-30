import {
  firstInstalmentOutstandingPence,
  isFirstInstalmentSatisfied,
  remainingSchedulePence,
  type MembershipScheduleBalanceItem,
} from "./membership-payment-rules";

export type MembershipScheduleSnapshot = {
  kind: string;
  status: string;
  amountPence: number;
  amountPaidPence?: number;
  dueDate?: Date | string;
  id?: string;
};

export type UnifiedPaymentState = {
  source: "membership" | "legacy_fees" | "none";
  hasPaymentSchedule: boolean;
  initialPaymentPaid: boolean;
  pendingBalancePence: number;
  packageTitle: string | null;
};

function asBalanceItems(schedule: MembershipScheduleSnapshot[]): MembershipScheduleBalanceItem[] {
  return schedule.map((item, index) => ({
    id: item.id || `schedule-${index}`,
    kind: item.kind,
    amountPence: item.amountPence,
    amountPaidPence: item.amountPaidPence || (item.status === "paid" ? item.amountPence : 0),
    dueDate: item.dueDate || new Date(0),
    status: item.status,
  }));
}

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
    const items = asBalanceItems(input.membership.schedule);
    const pendingBalancePence = items
      .filter((item) => item.status === "pending" || item.status === "overdue")
      .reduce((sum, item) => sum + remainingSchedulePence(item), 0);
    return {
      source: "membership",
      hasPaymentSchedule: input.membership.schedule.length > 0,
      initialPaymentPaid: isFirstInstalmentSatisfied(items),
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

export function membershipFirstInstalmentOutstandingPence(schedule: MembershipScheduleSnapshot[]): number {
  return firstInstalmentOutstandingPence(asBalanceItems(schedule));
}
