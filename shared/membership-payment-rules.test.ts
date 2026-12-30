import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allocateMembershipPayment,
  canChargeSavedMembershipCard,
  evaluateMembershipEntitlementGate,
  firstInstalmentOutstandingPence,
  isFirstInstalmentSatisfied,
  remainingSchedulePence,
  reverseMembershipAllocations,
} from "./membership-payment-rules.ts";

const start = "2026-09-01T00:00:00.000Z";
const later = "2026-10-01T00:00:00.000Z";

const firstDaySchedule = [
  { id: "init", kind: "initial", amountPence: 5000, amountPaidPence: 0, dueDate: start, status: "pending" },
  { id: "rec1", kind: "recurring", amountPence: 3000, amountPaidPence: 0, dueDate: start, status: "pending" },
  { id: "bolt1", kind: "bolt_on", amountPence: 800, amountPaidPence: 0, dueDate: start, status: "pending" },
  { id: "rec2", kind: "recurring", amountPence: 3000, amountPaidPence: 0, dueDate: later, status: "pending" },
];

test("the first instalment is every schedule item due on the membership start day, including bolt-ons", () => {
  assert.equal(firstInstalmentOutstandingPence(firstDaySchedule), 8800);
  assert.equal(isFirstInstalmentSatisfied(firstDaySchedule), false);
});

test("a package with no start-day charges is not treated as an unpaid first instalment", () => {
  assert.equal(firstInstalmentOutstandingPence([]), 0);
  assert.equal(isFirstInstalmentSatisfied([]), true);
});

test("paying 3,000 pence of an 8,800 pence first instalment leaves 5,800 pence outstanding", () => {
  const allocation = allocateMembershipPayment({
    items: firstDaySchedule,
    amountPence: 3000,
    scope: "first_instalment",
  });
  assert.equal(allocation.allocatedPence, 3000);
  assert.deepEqual(allocation.allocations, [{ scheduleItemId: "init", amountPence: 3000 }]);

  const afterPartial = firstDaySchedule.map((item) => (
    item.id === "init" ? { ...item, amountPaidPence: 3000 } : item
  ));
  assert.equal(remainingSchedulePence(afterPartial[0]), 2000);
  assert.equal(firstInstalmentOutstandingPence(afterPartial), 5800);
  assert.equal(isFirstInstalmentSatisfied(afterPartial), false);
});

test("delivering the same 8,800 pence first-instalment credit twice must not allocate a second time", () => {
  const paid = firstDaySchedule.map((item) => (
    ["init", "rec1", "bolt1"].includes(item.id)
      ? { ...item, amountPaidPence: item.amountPence, status: "paid" }
      : item
  ));
  const replay = allocateMembershipPayment({
    items: paid,
    amountPence: 8800,
    scope: "first_instalment",
  });
  assert.equal(replay.allocatedPence, 0);
  assert.deepEqual(replay.allocations, []);
  assert.equal(isFirstInstalmentSatisfied(paid), true);
  assert.equal(firstInstalmentOutstandingPence(paid), 0);
});

test("a 2,000 pence refund of a 5,000 pence initial fee restores 2,000 pence outstanding", () => {
  const paidInitial = firstDaySchedule.map((item) => (
    item.id === "init" ? { ...item, amountPaidPence: 5000, status: "paid" } : item
  ));
  const reversed = reverseMembershipAllocations({
    items: paidInitial,
    allocations: [{ scheduleItemId: "init", amountPence: 5000 }],
    refundDeltaPence: 2000,
  });
  const initial = reversed.find((item) => item.id === "init");
  assert.equal(initial?.amountPaidPence, 3000);
  assert.equal(initial?.status, "pending");
  assert.equal(remainingSchedulePence(initial!), 2000);
});

test("a saved card is charged only after the parent has given explicit consent", () => {
  assert.equal(canChargeSavedMembershipCard({
    consentGranted: false,
    paymentMethodId: "pm_test",
  }), false);
  assert.equal(canChargeSavedMembershipCard({
    consentGranted: true,
    paymentMethodId: null,
  }), false);
  assert.equal(canChargeSavedMembershipCard({
    consentGranted: true,
    paymentMethodId: "pm_test",
    revokedAt: "2026-09-02T00:00:00.000Z",
  }), false);
  assert.equal(canChargeSavedMembershipCard({
    consentGranted: true,
    paymentMethodId: "pm_test",
  }), true);
});

test("a configured entitlement gate allows access only when the child holds that purchased key", () => {
  const allowed = evaluateMembershipEntitlementGate({
    gates: { match_selection: "squad_training" },
    feature: "match_selection",
    playerKeys: ["squad_training", "match_kit"],
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.requiredKey, "squad_training");

  const denied = evaluateMembershipEntitlementGate({
    gates: { match_selection: "squad_training" },
    feature: "match_selection",
    playerKeys: ["match_kit"],
  });
  assert.equal(denied.allowed, false);
  assert.equal(denied.requiredKey, "squad_training");

  const ungated = evaluateMembershipEntitlementGate({
    gates: {},
    feature: "match_selection",
    playerKeys: [],
  });
  assert.equal(ungated.allowed, true);
  assert.equal(ungated.requiredKey, null);
});
