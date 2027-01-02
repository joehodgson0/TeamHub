import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_NOTIFICATION_PREFERENCES, shouldDeliverPushForKind } from "./push-notification-rules.ts";

test("urgent, attendance requests and reminders always send a push", () => {
  assert.equal(shouldDeliverPushForKind("urgent", { muteGeneral: true }), true);
  assert.equal(shouldDeliverPushForKind("attendance_request", { muteGeneral: true }), true);
  assert.equal(shouldDeliverPushForKind("reminder", { muteGeneral: true }), true);
});

test("general and post-like messages send a push unless the user muted them", () => {
  assert.equal(shouldDeliverPushForKind("general", DEFAULT_NOTIFICATION_PREFERENCES), true);
  assert.equal(shouldDeliverPushForKind("team_update", { muteGeneral: false }), true);
  assert.equal(shouldDeliverPushForKind("general", { muteGeneral: true }), false);
  assert.equal(shouldDeliverPushForKind("match_report", { muteGeneral: true }), false);
  assert.equal(shouldDeliverPushForKind("kit_notice", { muteGeneral: true }), false);
  assert.equal(shouldDeliverPushForKind("event_notice", { muteGeneral: true }), false);
});
