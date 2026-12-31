import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";
process.env.NODE_ENV = "test";

const { db } = await import("../db.ts");
const {
  adminExportAudits,
  clubMemberships,
  clubs,
  kitCatalogueItems,
  kitOrderLines,
  kitOrders,
  payments,
  squadNumberAllocations,
  teams,
  users,
} = await import("@shared/schema");
const { startPlayerRegistration } = await import("./registrationService.ts");
const { approveSquadNumberRequest, requestSquadNumber } = await import("./squadNumberService.ts");
const { getCurrentSeason } = await import("@shared/season");
const { getAdminDashboard } = await import("./adminDashboardService.ts");
const {
  KitShopError,
  addKitBasketLine,
  archiveKitCatalogueItem,
  checkoutKitBasket,
  createKitCatalogueItem,
  exportKitSupplierCsv,
  getKitBasket,
  getKitOrderForActor,
  listKitCatalogueForParent,
  listKitOrdersForStaff,
  listKitOrdersForParent,
  processMockKitPayment,
  settleVerifiedKitPayment,
  updateKitCatalogueItem,
  updateKitOrderFulfilment,
} = await import("./kitShopService.ts");

const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
  managerB: `user_${randomUUID()}`,
  secretaryA: `user_${randomUUID()}`,
  coachA: `user_${randomUUID()}`,
  financeA: `user_${randomUUID()}`,
};

async function insertUser(
  id: string,
  email: string,
  roles: string[],
  clubId: string,
  teamIds: string[] = [],
) {
  await db.insert(users).values({
    id,
    email,
    password: "hashed",
    firstName: email.split("@")[0],
    lastName: "Test",
    roles: roles as any,
    clubId,
    activeClubId: clubId,
    teamIds,
  });
  await db.insert(clubMemberships).values({
    userId: id,
    clubId,
    roles: roles.filter((role) =>
      ["coach", "parent", "clubManager", "secretary", "finance", "headCoach"].includes(role),
    ) as any,
  });
}

let childA = "";
let childB = "";
let itemId = "";
let variantId = "";
const season = getCurrentSeason();

before(async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  await db.insert(clubs).values([
    { id: ids.clubA, name: "Club A", code: `KA${suffix}`, platformFeeBps: 250 },
    { id: ids.clubB, name: "Club B", code: `KB${suffix}` },
  ]);
  await db.insert(teams).values([
    { id: ids.teamA, name: "Team A", ageGroup: "U10", code: `KA${suffix}`, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamB, name: "Team B", ageGroup: "U11", code: `KB${suffix}`, clubId: ids.clubB, playerIds: [] },
  ]);
  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);
  await insertUser(ids.managerB, `manager-b-${ids.managerB}@example.test`, ["clubManager"], ids.clubB);
  await insertUser(ids.secretaryA, `secretary-a-${ids.secretaryA}@example.test`, ["secretary"], ids.clubA);
  await insertUser(ids.coachA, `coach-a-${ids.coachA}@example.test`, ["coach"], ids.clubA, [ids.teamA]);
  await insertUser(ids.financeA, `finance-a-${ids.financeA}@example.test`, ["finance"], ids.clubA);

  const first = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: `KA${suffix}`,
  });
  const second = await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Ben Cole",
    dateOfBirth: new Date("2015-03-10"),
    teamCode: `KB${suffix}`,
  });
  childA = first.player.id;
  childB = second.player.id;

  const requested = await requestSquadNumber({
    actorUserId: ids.parentA,
    playerId: childA,
    number: 9,
    season,
  });
  await approveSquadNumberRequest({ actorUserId: ids.managerA, allocationId: requested.id });
});

after(async () => {
  // Unique fixture IDs are left in the local test database.
});

test("a coach cannot create a club catalogue item", async () => {
  const denied = await createKitCatalogueItem({
    actorUserId: ids.coachA,
    clubId: ids.clubA,
    name: "Home shirt",
    description: "Match shirt",
    pricePence: 2450,
    fulfilmentMode: "made_to_order",
    allowInitials: true,
    allowName: true,
    allowSquadNumber: true,
    variants: [{ sizeLabel: "YS", stockQuantity: null }],
  }).catch((error) => error);
  assert.equal(denied.statusCode, 403);
});

test("a club manager can add a 2,450 pence home shirt with size YS", async () => {
  const created = await createKitCatalogueItem({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
    name: "Home shirt",
    description: "Match shirt",
    imageUrl: "https://example.test/home-shirt.png",
    pricePence: 2450,
    fulfilmentMode: "made_to_order",
    allowInitials: true,
    allowName: true,
    allowSquadNumber: true,
    variants: [{ sizeLabel: "YS", stockQuantity: null }, { sizeLabel: "YM", stockQuantity: null }],
  });
  itemId = created.id;
  variantId = created.variants.find((variant) => variant.sizeLabel === "YS")!.id;
  assert.equal(created.pricePence, 2450);
  assert.equal(created.status, "active");
  const shop = await listKitCatalogueForParent({ actorUserId: ids.parentA, playerId: childA });
  assert.equal(shop.items.some((item) => item.id === itemId && item.pricePence === 2450), true);
});

test("a parent cannot browse another club's shop for a child they do not own", async () => {
  const denied = await listKitCatalogueForParent({
    actorUserId: ids.parentA,
    playerId: childB,
  }).catch((error) => error);
  assert.equal(denied.statusCode, 403);
});

test("squad-number personalisation defaults to Ava Cole's approved number 9", async () => {
  const basket = await addKitBasketLine({
    actorUserId: ids.parentA,
    playerId: childA,
    itemId,
    variantId,
    quantity: 1,
    personalisation: { initials: "AC", name: "Cole" },
  });
  assert.equal(basket.lines[0]?.personalisation.squadNumber, 9);
  assert.equal(basket.totalPence, 2450);
});

test("a parent cannot order shirt number 10 when Ava Cole holds 9", async () => {
  const denied = await addKitBasketLine({
    actorUserId: ids.parentA,
    playerId: childA,
    itemId,
    variantId,
    quantity: 1,
    personalisation: { squadNumber: 10 },
  }).catch((error) => error);
  assert.equal(denied.statusCode, 400);
  const basket = await getKitBasket({ actorUserId: ids.parentA, playerId: childA });
  assert.equal(basket.lines.every((line) => line.personalisation.squadNumber !== 10), true);
});

test("checkout snapshots 2,450 pence and later catalogue edits do not rewrite the order", async () => {
  const order = await checkoutKitBasket({
    actorUserId: ids.parentA,
    playerId: childA,
    idempotencyKey: `kit-${ids.parentA}-1`,
  });
  assert.equal(order.paymentStatus, "pending_payment");
  assert.equal(order.totalPence, 2450);
  assert.equal(order.lines[0]?.unitPricePence, 2450);
  assert.equal(order.lines[0]?.sizeLabel, "YS");
  assert.equal(order.lines[0]?.personalisation.squadNumber, 9);
  assert.equal(order.displayStatus, "pending_payment");

  await updateKitCatalogueItem({
    actorUserId: ids.managerA,
    itemId,
    pricePence: 3100,
    name: "Home shirt 2027",
  });
  const stored = await getKitOrderForActor({ actorUserId: ids.parentA, orderId: order.id });
  assert.equal(stored.totalPence, 2450);
  assert.equal(stored.lines[0]?.itemName, "Home shirt");
  assert.equal(stored.lines[0]?.unitPricePence, 2450);
  assert.equal(stored.lines[0]?.personalisation.squadNumber, 9);

  const retry = await checkoutKitBasket({
    actorUserId: ids.parentA,
    playerId: childA,
    idempotencyKey: `kit-${ids.parentA}-1`,
  });
  assert.equal(retry.id, order.id);
});

test("a failed mock payment leaves the 2,450 pence order unpaid", async () => {
  const orders = await listKitOrdersForParent({ actorUserId: ids.parentA });
  const pending = orders.find((order) => order.paymentStatus === "pending_payment");
  assert.ok(pending);
  const failed = await processMockKitPayment({
    userId: ids.parentA,
    orderId: pending!.id,
    outcome: "failure",
  });
  assert.equal(failed.status, "failed");
  const stored = await getKitOrderForActor({ actorUserId: ids.parentA, orderId: pending!.id });
  assert.equal(stored.paymentStatus, "pending_payment");
  assert.notEqual(stored.displayStatus, "paid");
});

test("the same verified 2,450 pence kit payment delivered twice marks the order paid once", async () => {
  const orders = await listKitOrdersForParent({ actorUserId: ids.parentA });
  const pending = orders.find((order) => order.totalPence === 2450);
  assert.ok(pending);
  const paid = await processMockKitPayment({
    userId: ids.parentA,
    orderId: pending!.id,
    outcome: "success",
  });
  assert.equal(paid.status, "succeeded");
  const first = await getKitOrderForActor({ actorUserId: ids.parentA, orderId: pending!.id });
  assert.equal(first.paymentStatus, "paid");
  assert.equal(first.displayStatus, "paid");
  assert.equal(first.amountPaidPence, 2450);

  await settleVerifiedKitPayment({
    paymentId: paid.id,
    providerPaymentId: paid.providerPaymentId || `mock_${paid.id}`,
  });
  const second = await getKitOrderForActor({ actorUserId: ids.parentA, orderId: pending!.id });
  assert.equal(second.paymentStatus, "paid");
  assert.equal(second.amountPaidPence, 2450);
  const paymentRows = await db.select().from(payments).where(eq(payments.kitOrderId, pending!.id));
  const succeeded = paymentRows.filter((row) => row.status === "succeeded");
  assert.equal(succeeded.length, 1);
  assert.equal(succeeded[0]?.amount, 2450);
});

test("another parent cannot read Ava Cole's kit order", async () => {
  const orders = await listKitOrdersForParent({ actorUserId: ids.parentA });
  const denied = await getKitOrderForActor({
    actorUserId: ids.parentB,
    orderId: orders[0]!.id,
  }).catch((error) => error);
  assert.equal(denied.statusCode, 403);
});

test("staff fulfilment can move a paid order to sent to supplier and then ready for collection", async () => {
  const staffOrders = await listKitOrdersForStaff({
    actorUserId: ids.secretaryA,
    clubId: ids.clubA,
    status: "paid",
  });
  const paid = staffOrders.find((order) => order.paymentStatus === "paid");
  assert.ok(paid);
  const sent = await updateKitOrderFulfilment({
    actorUserId: ids.secretaryA,
    orderId: paid!.id,
    fulfilmentStatus: "sent_to_supplier",
  });
  assert.equal(sent.displayStatus, "sent_to_supplier");
  const ready = await updateKitOrderFulfilment({
    actorUserId: ids.managerA,
    orderId: paid!.id,
    fulfilmentStatus: "ready_for_collection",
  });
  assert.equal(ready.displayStatus, "ready_for_collection");
});

test("a manager from another club cannot export Club A supplier orders", async () => {
  const denied = await exportKitSupplierCsv({
    actorUserId: ids.managerB,
    clubId: ids.clubA,
  }).catch((error) => error);
  assert.equal(denied.statusCode, 403);
});

test("the supplier CSV lists item, size, personalisation, quantity, child, team and order ref for Club A only", async () => {
  const exported = await exportKitSupplierCsv({
    actorUserId: ids.managerA,
    clubId: ids.clubA,
  });
  assert.match(exported.csv, /item,size,personalisation,quantity,child,team,orderRef/);
  assert.match(exported.csv, /Home shirt/);
  assert.match(exported.csv, /YS/);
  assert.match(exported.csv, /Number 9/);
  assert.match(exported.csv, /Ava Cole/);
  assert.match(exported.csv, /Team A/);
  assert.equal(exported.csv.includes("Ben Cole"), false);
  assert.equal(exported.rowCount >= 1, true);

  const audits = await db.select().from(adminExportAudits).where(and(
    eq(adminExportAudits.clubId, ids.clubA),
    eq(adminExportAudits.reportType, "kit_orders"),
  ));
  assert.equal(audits.length >= 1, true);
  assert.equal(audits.some((row) => row.actorUserId === ids.managerA && row.rowCount === exported.rowCount), true);
  assert.equal(JSON.stringify(audits).includes("Ava Cole"), false);
});

test("administration totals include the paid kit order and omit another club's orders", async () => {
  const dashboard = await getAdminDashboard({ actorUserId: ids.managerA, clubId: ids.clubA });
  assert.equal((dashboard.totals.kitOrdersPaid ?? 0) >= 1, true);
  assert.equal((dashboard.totals.kitAmountPaidPence ?? 0) >= 2450, true);
  assert.equal(dashboard.queues.kitOrders?.some((row: { playerName: string }) => row.playerName === "Ava Cole"), true);
  const other = await getAdminDashboard({ actorUserId: ids.managerB, clubId: ids.clubB }).catch((error) => error);
  if (!(other instanceof Error) && other.queues) {
    assert.equal(other.queues.kitOrders?.some((row: { playerName: string }) => row.playerName === "Ava Cole") ?? false, false);
  }
});

test("archiving a catalogue item hides it from the parent shop and keeps the purchased snapshot", async () => {
  await archiveKitCatalogueItem({ actorUserId: ids.managerA, itemId });
  const shop = await listKitCatalogueForParent({ actorUserId: ids.parentA, playerId: childA });
  assert.equal(shop.items.some((item) => item.id === itemId), false);
  const orders = await listKitOrdersForParent({ actorUserId: ids.parentA });
  const purchased = orders.find((order) => order.lines[0]?.itemId === itemId);
  assert.equal(purchased?.lines[0]?.itemName, "Home shirt");
  assert.equal(purchased?.lines[0]?.unitPricePence, 2450);
  const [item] = await db.select().from(kitCatalogueItems).where(eq(kitCatalogueItems.id, itemId));
  assert.equal(item?.status, "archived");
  const lines = await db.select().from(kitOrderLines).where(eq(kitOrderLines.itemId, itemId));
  assert.equal(lines[0]?.squadNumber, 9);
  const allocations = await db.select().from(squadNumberAllocations).where(eq(squadNumberAllocations.playerId, childA));
  assert.equal(allocations.some((row) => row.number === 9 && row.status === "approved"), true);
  const storedOrders = await db.select().from(kitOrders).where(eq(kitOrders.playerId, childA));
  assert.equal(storedOrders.length >= 1, true);
});

test("mock kit payments are rejected outside development and test", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const orders = await listKitOrdersForParent({ actorUserId: ids.parentA });
    const denied = await processMockKitPayment({
      userId: ids.parentA,
      orderId: orders[0]!.id,
      outcome: "success",
    }).catch((error) => error);
    assert.equal(denied instanceof KitShopError || denied.statusCode === 403, true);
    assert.equal(denied.statusCode, 403);
  } finally {
    process.env.NODE_ENV = previous;
  }
});
