import assert from "node:assert/strict";
import { test } from "node:test";
import {
  KIT_ORDER_DISPLAY_STATUSES,
  displayKitOrderStatus,
  formatPersonalisation,
  resolveSquadNumberPersonalisation,
  snapshotLineTotalPence,
} from "./kit-shop-rules.ts";

test("squad-number personalisation defaults to the child's approved number", () => {
  const resolved = resolveSquadNumberPersonalisation({
    allowSquadNumber: true,
    requestedNumber: undefined,
    approvedNumber: 9,
  });
  assert.equal(resolved.ok, true);
  if (resolved.ok) assert.equal(resolved.squadNumber, 9);
});

test("a parent cannot personalise kit with a squad number the child does not hold", () => {
  const resolved = resolveSquadNumberPersonalisation({
    allowSquadNumber: true,
    requestedNumber: 10,
    approvedNumber: 9,
  });
  assert.equal(resolved.ok, false);
  if (!resolved.ok) {
    assert.match(resolved.error, /approved squad number/i);
  }
});

test("squad-number personalisation is rejected when the child has no approved number", () => {
  const resolved = resolveSquadNumberPersonalisation({
    allowSquadNumber: true,
    requestedNumber: 9,
    approvedNumber: null,
  });
  assert.equal(resolved.ok, false);
});

test("a purchased line keeps the snapshot unit price of 2,450 pence after the catalogue later changes", () => {
  assert.equal(snapshotLineTotalPence({ unitPricePence: 2450, quantity: 2 }), 4900);
});

test("order display status keeps payment and fulfilment distinct", () => {
  assert.equal(displayKitOrderStatus({ paymentStatus: "pending_payment", fulfilmentStatus: "none" }), "pending_payment");
  assert.equal(displayKitOrderStatus({ paymentStatus: "paid", fulfilmentStatus: "awaiting_fulfilment" }), "paid");
  assert.equal(displayKitOrderStatus({ paymentStatus: "paid", fulfilmentStatus: "sent_to_supplier" }), "sent_to_supplier");
  assert.equal(displayKitOrderStatus({ paymentStatus: "paid", fulfilmentStatus: "ready_for_collection" }), "ready_for_collection");
  assert.equal(displayKitOrderStatus({ paymentStatus: "paid", fulfilmentStatus: "dispatched" }), "dispatched");
  assert.equal(displayKitOrderStatus({ paymentStatus: "paid", fulfilmentStatus: "completed" }), "completed");
  assert.equal(displayKitOrderStatus({ paymentStatus: "refunded", fulfilmentStatus: "cancelled" }), "refunded");
  assert.deepEqual([...KIT_ORDER_DISPLAY_STATUSES], [
    "pending_payment",
    "paid",
    "sent_to_supplier",
    "ready_for_collection",
    "dispatched",
    "completed",
    "cancelled",
    "refunded",
  ]);
});

test("supplier personalisation text includes initials, name and the snapshotted squad number", () => {
  assert.equal(
    formatPersonalisation({ initials: "AC", name: "Cole", squadNumber: 9 }),
    "Initials AC; Name Cole; Number 9",
  );
});
