/** Pure helpers for FR-04 membership collection, balances, consent, and entitlements. */

export type MembershipScheduleBalanceItem = {
  id: string;
  kind: string;
  amountPence: number;
  amountPaidPence: number;
  dueDate: Date | string;
  status: string;
};

export type MembershipPaymentAllocation = {
  scheduleItemId: string;
  amountPence: number;
};

export type MembershipPaymentScope = "first_instalment" | "due" | "item";

function utcDayKey(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10);
}

export function remainingSchedulePence(item: Pick<MembershipScheduleBalanceItem, "amountPence" | "amountPaidPence" | "status">): number {
  if (item.status === "cancelled" || item.status === "paid") return 0;
  return Math.max(0, item.amountPence - (item.amountPaidPence || 0));
}

export function firstInstalmentItems<T extends MembershipScheduleBalanceItem>(items: T[]): T[] {
  const active = items.filter((item) => item.status !== "cancelled");
  if (active.length === 0) return [];
  const earliest = active.reduce((min, item) => {
    const time = new Date(item.dueDate).getTime();
    return time < min ? time : min;
  }, Number.POSITIVE_INFINITY);
  const startDay = utcDayKey(new Date(earliest));
  return active.filter((item) => utcDayKey(item.dueDate) === startDay);
}

export function firstInstalmentOutstandingPence(items: MembershipScheduleBalanceItem[]): number {
  return firstInstalmentItems(items).reduce((sum, item) => sum + remainingSchedulePence(item), 0);
}

export function isFirstInstalmentSatisfied(items: MembershipScheduleBalanceItem[]): boolean {
  return firstInstalmentOutstandingPence(items) === 0;
}

function allocationOrder(items: MembershipScheduleBalanceItem[]): MembershipScheduleBalanceItem[] {
  const kindRank = (kind: string) => (kind === "initial" ? 0 : kind === "recurring" ? 1 : 2);
  return [...items].sort((left, right) => {
    const due = new Date(left.dueDate).getTime() - new Date(right.dueDate).getTime();
    if (due !== 0) return due;
    return kindRank(left.kind) - kindRank(right.kind);
  });
}

export function allocateMembershipPayment(input: {
  items: MembershipScheduleBalanceItem[];
  amountPence: number;
  scope: MembershipPaymentScope;
  scheduleItemId?: string;
  asOf?: Date;
}): { allocatedPence: number; allocations: MembershipPaymentAllocation[] } {
  const amountPence = Math.max(0, Math.trunc(input.amountPence));
  if (amountPence <= 0) return { allocatedPence: 0, allocations: [] };

  let candidates = input.items.filter((item) => remainingSchedulePence(item) > 0);
  if (input.scope === "first_instalment") {
    const firstIds = new Set(firstInstalmentItems(input.items).map((item) => item.id));
    candidates = candidates.filter((item) => firstIds.has(item.id));
  } else if (input.scope === "item") {
    candidates = candidates.filter((item) => item.id === input.scheduleItemId);
  } else if (input.scope === "due") {
    const asOf = input.asOf ?? new Date();
    candidates = candidates.filter((item) => new Date(item.dueDate).getTime() <= asOf.getTime());
  }

  const allocations: MembershipPaymentAllocation[] = [];
  let remaining = amountPence;
  for (const item of allocationOrder(candidates)) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, remainingSchedulePence(item));
    if (take <= 0) continue;
    allocations.push({ scheduleItemId: item.id, amountPence: take });
    remaining -= take;
  }

  return {
    allocatedPence: amountPence - remaining,
    allocations,
  };
}

export function reverseMembershipAllocations(input: {
  items: MembershipScheduleBalanceItem[];
  allocations: MembershipPaymentAllocation[];
  refundDeltaPence: number;
}): MembershipScheduleBalanceItem[] {
  let remaining = Math.max(0, Math.trunc(input.refundDeltaPence));
  const paidByItem = new Map(input.allocations.map((allocation) => [allocation.scheduleItemId, allocation.amountPence]));
  const reversed = [...input.allocations].reverse();
  const nextPaid = new Map(input.items.map((item) => [item.id, item.amountPaidPence]));

  for (const allocation of reversed) {
    if (remaining <= 0) break;
    const available = Math.min(allocation.amountPence, nextPaid.get(allocation.scheduleItemId) || 0);
    const take = Math.min(remaining, available);
    if (take <= 0) continue;
    nextPaid.set(allocation.scheduleItemId, (nextPaid.get(allocation.scheduleItemId) || 0) - take);
    remaining -= take;
    paidByItem.set(allocation.scheduleItemId, allocation.amountPence - take);
  }

  return input.items.map((item) => {
    const amountPaidPence = nextPaid.get(item.id) ?? item.amountPaidPence;
    if (item.status === "cancelled") return { ...item, amountPaidPence };
    const status = amountPaidPence >= item.amountPence
      ? "paid"
      : item.status === "overdue"
        ? "overdue"
        : "pending";
    return { ...item, amountPaidPence, status };
  });
}

export function canChargeSavedMembershipCard(input: {
  consentGranted: boolean;
  paymentMethodId?: string | null;
  revokedAt?: Date | string | null;
}): boolean {
  return input.consentGranted === true
    && Boolean(input.paymentMethodId)
    && !input.revokedAt;
}

export function evaluateMembershipEntitlementGate(input: {
  gates: Record<string, string> | null | undefined;
  feature: string;
  playerKeys: string[];
}): { allowed: boolean; requiredKey: string | null } {
  const requiredKey = input.gates?.[input.feature]?.trim() || null;
  if (!requiredKey) return { allowed: true, requiredKey: null };
  return {
    allowed: input.playerKeys.includes(requiredKey),
    requiredKey,
  };
}

export function playerHasEntitlement(playerKeys: string[], requiredKey: string): boolean {
  return Boolean(requiredKey) && playerKeys.includes(requiredKey);
}
