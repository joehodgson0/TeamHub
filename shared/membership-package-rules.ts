/** Pure helpers for FR-03 membership packages, schedules, and entitlements. */

export const MEMBERSHIP_BILLING_FREQUENCIES = ["monthly", "termly", "annual", "one_off"] as const;
export type MembershipBillingFrequency = (typeof MEMBERSHIP_BILLING_FREQUENCIES)[number];

export const MEMBERSHIP_PACKAGE_STATUSES = ["draft", "published", "archived"] as const;
export type MembershipPackageStatus = (typeof MEMBERSHIP_PACKAGE_STATUSES)[number];

export const MEMBERSHIP_SUBSCRIPTION_STATUSES = ["active", "paused", "cancel_pending", "cancelled"] as const;
export type MembershipSubscriptionStatus = (typeof MEMBERSHIP_SUBSCRIPTION_STATUSES)[number];

export const CURRENT_MEMBERSHIP_STATUSES = ["active", "paused", "cancel_pending"] as const;

export const DEFAULT_MEMBERSHIP_LIFECYCLE = {
  noticePeriodDays: 30,
  allowChange: true,
  allowPause: true,
  allowCancel: true,
} as const;

export type MembershipBenefit = {
  key: string;
  label: string;
};

export type MembershipScheduleDraft = {
  kind: "initial" | "recurring" | "bolt_on";
  description: string;
  amountPence: number;
  dueDate: Date;
};

export function isMembershipBillingFrequency(value: string): value is MembershipBillingFrequency {
  return (MEMBERSHIP_BILLING_FREQUENCIES as readonly string[]).includes(value);
}

export function isCurrentMembershipStatus(status: string): boolean {
  return (CURRENT_MEMBERSHIP_STATUSES as readonly string[]).includes(status);
}

export function formatPenceAsGbp(pence: number): string {
  const sign = pence < 0 ? "-" : "";
  const absolute = Math.abs(pence);
  const pounds = Math.trunc(absolute / 100);
  const remainder = absolute % 100;
  return `${sign}£${pounds}.${String(remainder).padStart(2, "0")}`;
}

function addUtcMonths(start: Date, months: number): Date {
  return new Date(Date.UTC(
    start.getUTCFullYear(),
    start.getUTCMonth() + months,
    start.getUTCDate(),
    start.getUTCHours(),
    start.getUTCMinutes(),
    start.getUTCSeconds(),
    start.getUTCMilliseconds(),
  ));
}

function instalmentCount(frequency: MembershipBillingFrequency): number {
  if (frequency === "monthly") return 12;
  if (frequency === "termly") return 3;
  return 1;
}

function monthStep(frequency: MembershipBillingFrequency): number {
  if (frequency === "monthly") return 1;
  if (frequency === "termly") return 4;
  return 12;
}

function chargesForFrequency(
  frequency: MembershipBillingFrequency,
  amountPence: number,
  startDate: Date,
  kind: "recurring" | "bolt_on",
  description: string,
): MembershipScheduleDraft[] {
  if (amountPence <= 0) return [];
  const count = instalmentCount(frequency);
  const step = monthStep(frequency);
  return Array.from({ length: count }, (_, index) => ({
    kind,
    description,
    amountPence,
    dueDate: addUtcMonths(startDate, index * step),
  }));
}

export function buildMembershipPaymentSchedule(input: {
  billingFrequency: MembershipBillingFrequency;
  recurringPricePence: number;
  initialFeePence: number;
  boltOns: Array<{ title: string; pricePence: number; billingFrequency: MembershipBillingFrequency }>;
  startDate: Date;
}): MembershipScheduleDraft[] {
  const items: MembershipScheduleDraft[] = [];
  if (input.initialFeePence > 0) {
    items.push({
      kind: "initial",
      description: "Initial membership fee",
      amountPence: input.initialFeePence,
      dueDate: input.startDate,
    });
  }
  items.push(
    ...chargesForFrequency(
      input.billingFrequency,
      input.recurringPricePence,
      input.startDate,
      "recurring",
      input.billingFrequency === "one_off" ? "One-off membership fee" : "Membership subscription",
    ),
  );
  for (const boltOn of input.boltOns) {
    items.push(
      ...chargesForFrequency(
        boltOn.billingFrequency,
        boltOn.pricePence,
        input.startDate,
        "bolt_on",
        boltOn.title,
      ),
    );
  }
  return items;
}

export function collectActiveEntitlementKeys(input: {
  subscriptionStatus: string;
  packageBenefitKeys: string[];
  purchasedBoltOns: Array<{ status: string; entitlementKeys: string[] }>;
}): string[] {
  if (input.subscriptionStatus !== "active" && input.subscriptionStatus !== "cancel_pending") {
    return [];
  }
  const keys = new Set<string>(input.packageBenefitKeys.filter(Boolean));
  for (const boltOn of input.purchasedBoltOns) {
    if (boltOn.status !== "active") continue;
    for (const key of boltOn.entitlementKeys) {
      if (key) keys.add(key);
    }
  }
  return [...keys];
}

export function pendingBalancePence(items: Array<{ status: string; amountPence: number; amountPaidPence?: number }>): number {
  return items
    .filter((item) => item.status === "pending" || item.status === "overdue")
    .reduce((sum, item) => sum + Math.max(0, item.amountPence - (item.amountPaidPence || 0)), 0);
}
