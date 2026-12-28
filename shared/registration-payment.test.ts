import assert from "node:assert/strict";
import test from "node:test";
import { unifyRegistrationPaymentState } from "./registration-payment.ts";

test("a confirmed membership package counts as a payment schedule even when legacy fees are empty", () => {
  const state = unifyRegistrationPaymentState({
    membership: {
      title: "Soccer School",
      schedule: [
        { kind: "initial", status: "pending", amountPence: 5000 },
        { kind: "recurring", status: "pending", amountPence: 3000 },
      ],
    },
    legacyHasSchedule: false,
    legacyInitialPaid: false,
    legacyPendingBalancePence: 0,
  });
  assert.equal(state.source, "membership");
  assert.equal(state.hasPaymentSchedule, true);
  assert.equal(state.initialPaymentPaid, false);
  assert.equal(state.pendingBalancePence, 8000);
  assert.equal(state.packageTitle, "Soccer School");
});

test("a membership with no initial fee treats the initial payment as satisfied", () => {
  const state = unifyRegistrationPaymentState({
    membership: {
      title: "Termly training",
      schedule: [{ kind: "recurring", status: "pending", amountPence: 9000 }],
    },
    legacyHasSchedule: false,
    legacyInitialPaid: false,
    legacyPendingBalancePence: 0,
  });
  assert.equal(state.hasPaymentSchedule, true);
  assert.equal(state.initialPaymentPaid, true);
});

test("legacy fee enrolment still satisfies the schedule when no membership package is selected", () => {
  const state = unifyRegistrationPaymentState({
    membership: null,
    legacyHasSchedule: true,
    legacyInitialPaid: true,
    legacyPendingBalancePence: 0,
  });
  assert.equal(state.source, "legacy_fees");
  assert.equal(state.hasPaymentSchedule, true);
  assert.equal(state.initialPaymentPaid, true);
});
