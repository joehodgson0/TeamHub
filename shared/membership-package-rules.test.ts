import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_MEMBERSHIP_LIFECYCLE,
  buildMembershipPaymentSchedule,
  collectActiveEntitlementKeys,
  formatPenceAsGbp,
} from "./membership-package-rules.ts";

test("monthly package preview charges the initial fee now and twelve recurring amounts in pence", () => {
  const schedule = buildMembershipPaymentSchedule({
    billingFrequency: "monthly",
    recurringPricePence: 3000,
    initialFeePence: 5000,
    boltOns: [{ title: "Video analysis", pricePence: 800, billingFrequency: "monthly" }],
    startDate: new Date("2026-09-01T00:00:00.000Z"),
  });

  assert.equal(schedule[0]?.kind, "initial");
  assert.equal(schedule[0]?.amountPence, 5000);
  assert.equal(schedule.filter((item) => item.kind === "recurring").length, 12);
  assert.equal(schedule.filter((item) => item.kind === "bolt_on").length, 12);
  assert.equal(schedule.reduce((sum, item) => sum + item.amountPence, 0), 5000 + (3000 * 12) + (800 * 12));
  assert.equal(schedule.every((item) => Number.isInteger(item.amountPence)), true);
});

test("one-off packages create a single recurring charge and no later instalments", () => {
  const schedule = buildMembershipPaymentSchedule({
    billingFrequency: "one_off",
    recurringPricePence: 12000,
    initialFeePence: 0,
    boltOns: [],
    startDate: new Date("2026-09-01T00:00:00.000Z"),
  });

  assert.deepEqual(schedule.map((item) => item.amountPence), [12000]);
  assert.equal(schedule[0]?.kind, "recurring");
});

test("active entitlements include package benefits plus only purchased bolt-on keys", () => {
  const keys = collectActiveEntitlementKeys({
    subscriptionStatus: "active",
    packageBenefitKeys: ["squad_training", "match_kit"],
    purchasedBoltOns: [
      { status: "active", entitlementKeys: ["video_analysis"] },
    ],
  });

  assert.deepEqual(keys.sort(), ["match_kit", "squad_training", "video_analysis"]);
  assert.equal(keys.includes("goalkeeper_clinic"), false);
});

test("paused memberships grant no entitlements and missed payments never appear in the entitlement helper", () => {
  const paused = collectActiveEntitlementKeys({
    subscriptionStatus: "paused",
    packageBenefitKeys: ["squad_training"],
    purchasedBoltOns: [{ status: "active", entitlementKeys: ["video_analysis"] }],
  });
  assert.deepEqual(paused, []);
});

test("default lifecycle rules keep a 30-day notice period and allow change, pause, and cancel", () => {
  assert.equal(DEFAULT_MEMBERSHIP_LIFECYCLE.noticePeriodDays, 30);
  assert.equal(DEFAULT_MEMBERSHIP_LIFECYCLE.allowChange, true);
  assert.equal(DEFAULT_MEMBERSHIP_LIFECYCLE.allowPause, true);
  assert.equal(DEFAULT_MEMBERSHIP_LIFECYCLE.allowCancel, true);
});

test("integer pence format as pounds without floating-point drift", () => {
  assert.equal(formatPenceAsGbp(3000), "£30.00");
  assert.equal(formatPenceAsGbp(805), "£8.05");
});
