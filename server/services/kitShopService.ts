import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import Stripe from "stripe";
import {
  adminExportAudits,
  kitBasketLines,
  kitBaskets,
  kitCatalogueItems,
  kitCatalogueVariants,
  kitOrderLines,
  kitOrderStatusHistory,
  kitOrders,
  payments,
  squadNumberAllocations,
  type KitBasketLine,
  type KitCatalogueItem,
  type KitCatalogueVariant,
  type KitOrder,
  type KitOrderLine,
  type PaymentMode,
} from "@shared/schema";
import {
  canTransitionKitFulfilment,
  displayKitOrderStatus,
  formatPersonalisation,
  kitOrderRef,
  normalisePersonalisation,
  resolveSquadNumberPersonalisation,
  snapshotLineTotalPence,
  type KitPersonalisation,
} from "@shared/kit-shop-rules";
import { getCurrentSeason } from "@shared/season";
import { db } from "../db";
import { storage } from "../storage";
import { getEmailProvider } from "../email";
import { areMockPaymentsEnabled } from "../paymentEnvironment";
import { getStripeCredentials } from "../stripeClient";
import {
  directAccountOptions,
  finalizeStripePayment,
  getModeOrThrow,
  getRequiredPublicConfig,
  requireReadyDirectAccount,
} from "../payments/stripe-connect-service";
import {
  buildDirectPaymentIntentParams,
  calculateCommission,
  calculateMockPaymentOutcome,
} from "../payments/payment-rules";
import { actorHasClubPermission, loadActor } from "./clubAccess";

export class KitShopError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "KitShopError";
  }
}

type CatalogueVariantInput = { sizeLabel: string; stockQuantity?: number | null };

type CatalogueItemView = {
  id: string;
  clubId: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  pricePence: number;
  fulfilmentMode: "stock" | "made_to_order";
  allowInitials: boolean;
  allowName: boolean;
  allowSquadNumber: boolean;
  status: "active" | "archived";
  variants: Array<{ id: string; sizeLabel: string; stockQuantity: number | null }>;
};

type OrderView = {
  id: string;
  orderRef: string;
  clubId: string;
  parentUserId: string;
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  paymentStatus: string;
  fulfilmentStatus: string;
  displayStatus: string;
  totalPence: number;
  amountPaidPence: number;
  createdAt: string;
  paidAt: string | null;
  lines: Array<{
    id: string;
    itemId: string | null;
    itemName: string;
    sizeLabel: string;
    quantity: number;
    unitPricePence: number;
    lineTotalPence: number;
    personalisation: KitPersonalisation;
  }>;
};

function csvEscape(value: unknown): string {
  const text = value == null ? "" : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function formatPounds(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

async function requireClubPermission(actorUserId: string, clubId: string, permission: Parameters<typeof actorHasClubPermission>[2]) {
  const actor = await loadActor(actorUserId);
  if (!actor) throw new KitShopError("Unauthorized", 401);
  if (!actorHasClubPermission(actor, clubId, permission)) {
    throw new KitShopError("You cannot manage kit records for this club", 403);
  }
  return actor;
}

async function requireGuardianChild(actorUserId: string, playerId: string) {
  const player = await storage.getPlayer(playerId);
  if (!player) throw new KitShopError("Child not found", 404);
  if (!(await storage.isPlayerGuardian(playerId, actorUserId))) {
    throw new KitShopError("You can only shop for your own children", 403);
  }
  const team = await storage.getTeam(player.teamId);
  if (!team) throw new KitShopError("Team not found", 404);
  return { player, team };
}

async function approvedSquadNumber(playerId: string, teamId: string) {
  const season = getCurrentSeason();
  const [allocation] = await db.select().from(squadNumberAllocations).where(and(
    eq(squadNumberAllocations.playerId, playerId),
    eq(squadNumberAllocations.teamId, teamId),
    eq(squadNumberAllocations.season, season),
    eq(squadNumberAllocations.status, "approved"),
  )).limit(1);
  return allocation ?? null;
}

async function loadItemWithVariants(itemId: string) {
  const [item] = await db.select().from(kitCatalogueItems).where(eq(kitCatalogueItems.id, itemId)).limit(1);
  if (!item) throw new KitShopError("Catalogue item not found", 404);
  const variants = await db.select().from(kitCatalogueVariants).where(eq(kitCatalogueVariants.itemId, itemId));
  return { item, variants };
}

function toCatalogueView(item: typeof kitCatalogueItems.$inferSelect, variants: Array<typeof kitCatalogueVariants.$inferSelect>): CatalogueItemView {
  return {
    id: item.id,
    clubId: item.clubId,
    name: item.name,
    description: item.description,
    imageUrl: item.imageUrl,
    pricePence: item.pricePence,
    fulfilmentMode: item.fulfilmentMode,
    allowInitials: item.allowInitials,
    allowName: item.allowName,
    allowSquadNumber: item.allowSquadNumber,
    status: item.status,
    variants: variants
      .slice()
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .map((variant) => ({
        id: variant.id,
        sizeLabel: variant.sizeLabel,
        stockQuantity: variant.stockQuantity,
      })),
  };
}

async function replaceVariants(itemId: string, variants: CatalogueVariantInput[], fulfilmentMode: "stock" | "made_to_order") {
  await db.delete(kitCatalogueVariants).where(eq(kitCatalogueVariants.itemId, itemId));
  const rows = variants.map((variant, index) => ({
    id: `kvar_${randomUUID()}`,
    itemId,
    sizeLabel: variant.sizeLabel.trim(),
    stockQuantity: fulfilmentMode === "stock" ? (variant.stockQuantity ?? 0) : null,
    sortOrder: index,
  }));
  if (rows.length) await db.insert(kitCatalogueVariants).values(rows);
}

async function writeHistory(input: {
  order: KitOrder;
  actorUserId?: string | null;
  toPaymentStatus: string;
  toFulfilmentStatus: string;
  note?: string;
}) {
  await db.insert(kitOrderStatusHistory).values({
    id: `khist_${randomUUID()}`,
    orderId: input.order.id,
    actorUserId: input.actorUserId ?? null,
    fromPaymentStatus: input.order.paymentStatus,
    toPaymentStatus: input.toPaymentStatus,
    fromFulfilmentStatus: input.order.fulfilmentStatus,
    toFulfilmentStatus: input.toFulfilmentStatus,
    note: input.note,
  });
}

async function toOrderView(order: KitOrder): Promise<OrderView> {
  const [player, team, lines] = await Promise.all([
    storage.getPlayer(order.playerId),
    storage.getTeam(order.teamId),
    db.select().from(kitOrderLines).where(eq(kitOrderLines.orderId, order.id)) as Promise<KitOrderLine[]>,
  ]);
  return {
    id: order.id,
    orderRef: order.orderRef,
    clubId: order.clubId,
    parentUserId: order.parentUserId,
    playerId: order.playerId,
    playerName: player?.name || "Unknown player",
    teamId: order.teamId,
    teamName: team?.name || "Team",
    paymentStatus: order.paymentStatus,
    fulfilmentStatus: order.fulfilmentStatus,
    displayStatus: displayKitOrderStatus(order),
    totalPence: order.totalPence,
    amountPaidPence: order.amountPaidPence,
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    lines: lines.map((line: KitOrderLine) => ({
      id: line.id,
      itemId: line.itemId,
      itemName: line.itemName,
      sizeLabel: line.sizeLabel,
      quantity: line.quantity,
      unitPricePence: line.unitPricePence,
      lineTotalPence: line.lineTotalPence,
      personalisation: {
        initials: line.initials,
        name: line.personalisedName,
        squadNumber: line.squadNumber,
      },
    })),
  };
}

async function sendParentEmail(order: KitOrder, subject: string, body: string) {
  const parent = await storage.getUser(order.parentUserId);
  if (!parent?.email) return;
  await getEmailProvider().sendEmail({
    to: parent.email,
    subject,
    text: body,
  });
}

async function ensureBasket(parentUserId: string, playerId: string, clubId: string) {
  const [existing] = await db.select().from(kitBaskets).where(and(
    eq(kitBaskets.parentUserId, parentUserId),
    eq(kitBaskets.playerId, playerId),
  )).limit(1);
  if (existing) return existing;
  const [created] = await db.insert(kitBaskets).values({
    id: `kbsk_${randomUUID()}`,
    clubId,
    parentUserId,
    playerId,
  }).returning();
  return created;
}

export async function createKitCatalogueItem(input: {
  actorUserId: string;
  clubId: string;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  pricePence: number;
  fulfilmentMode: "stock" | "made_to_order";
  allowInitials: boolean;
  allowName: boolean;
  allowSquadNumber: boolean;
  variants: CatalogueVariantInput[];
}) {
  await requireClubPermission(input.actorUserId, input.clubId, "kit.catalogue.manage");
  if (!Number.isInteger(input.pricePence) || input.pricePence < 0) {
    throw new KitShopError("Price must be a whole number of pence", 400);
  }
  if (!input.variants.length) throw new KitShopError("Add at least one size or variant", 400);
  const id = `kitem_${randomUUID()}`;
  const [item] = await db.insert(kitCatalogueItems).values({
    id,
    clubId: input.clubId,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    imageUrl: input.imageUrl?.trim() || null,
    pricePence: input.pricePence,
    fulfilmentMode: input.fulfilmentMode,
    allowInitials: input.allowInitials,
    allowName: input.allowName,
    allowSquadNumber: input.allowSquadNumber,
    status: "active",
    createdBy: input.actorUserId,
  }).returning();
  await replaceVariants(id, input.variants, input.fulfilmentMode);
  const variants = await db.select().from(kitCatalogueVariants).where(eq(kitCatalogueVariants.itemId, id));
  return toCatalogueView(item, variants);
}

export async function updateKitCatalogueItem(input: {
  actorUserId: string;
  itemId: string;
  name?: string;
  description?: string | null;
  imageUrl?: string | null;
  pricePence?: number;
  fulfilmentMode?: "stock" | "made_to_order";
  allowInitials?: boolean;
  allowName?: boolean;
  allowSquadNumber?: boolean;
  variants?: CatalogueVariantInput[];
}) {
  const { item } = await loadItemWithVariants(input.itemId);
  await requireClubPermission(input.actorUserId, item.clubId, "kit.catalogue.manage");
  if (input.pricePence != null && (!Number.isInteger(input.pricePence) || input.pricePence < 0)) {
    throw new KitShopError("Price must be a whole number of pence", 400);
  }
  const [updated] = await db.update(kitCatalogueItems).set({
    name: input.name?.trim() || item.name,
    description: input.description === undefined ? item.description : (input.description?.trim() || null),
    imageUrl: input.imageUrl === undefined ? item.imageUrl : (input.imageUrl?.trim() || null),
    pricePence: input.pricePence ?? item.pricePence,
    fulfilmentMode: input.fulfilmentMode ?? item.fulfilmentMode,
    allowInitials: input.allowInitials ?? item.allowInitials,
    allowName: input.allowName ?? item.allowName,
    allowSquadNumber: input.allowSquadNumber ?? item.allowSquadNumber,
    updatedAt: new Date(),
  }).where(eq(kitCatalogueItems.id, item.id)).returning();
  if (input.variants) {
    await replaceVariants(item.id, input.variants, updated.fulfilmentMode);
  }
  const variants = await db.select().from(kitCatalogueVariants).where(eq(kitCatalogueVariants.itemId, item.id));
  return toCatalogueView(updated, variants);
}

export async function archiveKitCatalogueItem(input: { actorUserId: string; itemId: string }) {
  const { item } = await loadItemWithVariants(input.itemId);
  await requireClubPermission(input.actorUserId, item.clubId, "kit.catalogue.manage");
  const [updated] = await db.update(kitCatalogueItems).set({
    status: "archived",
    updatedAt: new Date(),
  }).where(eq(kitCatalogueItems.id, item.id)).returning();
  const variants = await db.select().from(kitCatalogueVariants).where(eq(kitCatalogueVariants.itemId, item.id));
  return toCatalogueView(updated, variants);
}

export async function listKitCatalogueForStaff(input: { actorUserId: string; clubId: string }) {
  await requireClubPermission(input.actorUserId, input.clubId, "kit.catalogue.manage");
  const items: KitCatalogueItem[] = await db.select().from(kitCatalogueItems).where(eq(kitCatalogueItems.clubId, input.clubId));
  const itemIds = items.map((item) => item.id);
  const variants: KitCatalogueVariant[] = itemIds.length
    ? await db.select().from(kitCatalogueVariants).where(inArray(kitCatalogueVariants.itemId, itemIds))
    : [];
  return {
    items: items.map((item) => toCatalogueView(item, variants.filter((variant) => variant.itemId === item.id))),
  };
}

export async function listKitCatalogueForParent(input: { actorUserId: string; playerId: string }) {
  const { player, team } = await requireGuardianChild(input.actorUserId, input.playerId);
  const items: KitCatalogueItem[] = await db.select().from(kitCatalogueItems).where(and(
    eq(kitCatalogueItems.clubId, team.clubId),
    eq(kitCatalogueItems.status, "active"),
  ));
  const itemIds = items.map((item) => item.id);
  const variants: KitCatalogueVariant[] = itemIds.length
    ? await db.select().from(kitCatalogueVariants).where(inArray(kitCatalogueVariants.itemId, itemIds))
    : [];
  const allocation = await approvedSquadNumber(player.id, team.id);
  return {
    player: { id: player.id, name: player.name, teamId: team.id, teamName: team.name, clubId: team.clubId },
    approvedSquadNumber: allocation?.number ?? null,
    items: items.map((item) => toCatalogueView(item, variants.filter((variant) => variant.itemId === item.id))),
  };
}

export async function getKitBasket(input: { actorUserId: string; playerId: string }) {
  const { player, team } = await requireGuardianChild(input.actorUserId, input.playerId);
  const basket = await ensureBasket(input.actorUserId, player.id, team.clubId);
  const lines: KitBasketLine[] = await db.select().from(kitBasketLines).where(eq(kitBasketLines.basketId, basket.id));
  const itemIds = [...new Set(lines.map((line) => line.itemId))];
  const items: KitCatalogueItem[] = itemIds.length ? await db.select().from(kitCatalogueItems).where(inArray(kitCatalogueItems.id, itemIds)) : [];
  const variants: KitCatalogueVariant[] = itemIds.length ? await db.select().from(kitCatalogueVariants).where(inArray(kitCatalogueVariants.itemId, itemIds)) : [];
  const views = lines.map((line) => {
    const item = items.find((entry) => entry.id === line.itemId);
    const variant = variants.find((entry) => entry.id === line.variantId);
    const unitPricePence = item?.pricePence ?? 0;
    return {
      id: line.id,
      itemId: line.itemId,
      variantId: line.variantId,
      itemName: item?.name || "Item",
      sizeLabel: variant?.sizeLabel || "",
      quantity: line.quantity,
      unitPricePence,
      lineTotalPence: snapshotLineTotalPence({ unitPricePence, quantity: line.quantity }),
      personalisation: {
        initials: line.initials,
        name: line.personalisedName,
        squadNumber: line.squadNumber,
      },
    };
  });
  return {
    id: basket.id,
    playerId: player.id,
    clubId: team.clubId,
    lines: views,
    totalPence: views.reduce((sum: number, line: { lineTotalPence: number }) => sum + line.lineTotalPence, 0),
  };
}

export async function addKitBasketLine(input: {
  actorUserId: string;
  playerId: string;
  itemId: string;
  variantId: string;
  quantity: number;
  personalisation?: KitPersonalisation;
}) {
  const { player, team } = await requireGuardianChild(input.actorUserId, input.playerId);
  const { item, variants } = await loadItemWithVariants(input.itemId);
  if (item.clubId !== team.clubId || item.status !== "active") {
    throw new KitShopError("This item is not available in your club shop", 404);
  }
  const variant = variants.find((entry: KitCatalogueVariant) => entry.id === input.variantId);
  if (!variant) throw new KitShopError("Choose a size for this item", 400);
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new KitShopError("Quantity must be at least 1", 400);
  }
  if (item.fulfilmentMode === "stock" && (variant.stockQuantity ?? 0) < input.quantity) {
    throw new KitShopError("That size does not have enough stock", 409);
  }
  const names = normalisePersonalisation({
    allowInitials: item.allowInitials,
    allowName: item.allowName,
    initials: input.personalisation?.initials,
    name: input.personalisation?.name,
  });
  if (!names.ok) throw new KitShopError(names.error, 400);
  const allocation = await approvedSquadNumber(player.id, team.id);
  const squad = resolveSquadNumberPersonalisation({
    allowSquadNumber: item.allowSquadNumber,
    requestedNumber: input.personalisation?.squadNumber,
    approvedNumber: allocation?.number ?? null,
  });
  if (!squad.ok) throw new KitShopError(squad.error, 400);

  const basket = await ensureBasket(input.actorUserId, player.id, team.clubId);
  await db.insert(kitBasketLines).values({
    id: `kbl_${randomUUID()}`,
    basketId: basket.id,
    itemId: item.id,
    variantId: variant.id,
    quantity: input.quantity,
    initials: names.initials,
    personalisedName: names.name,
    squadNumber: squad.squadNumber,
  });
  await db.update(kitBaskets).set({ updatedAt: new Date() }).where(eq(kitBaskets.id, basket.id));
  return getKitBasket({ actorUserId: input.actorUserId, playerId: player.id });
}

export async function removeKitBasketLine(input: { actorUserId: string; playerId: string; lineId: string }) {
  const basket = await getKitBasket(input);
  const line = basket.lines.find((entry) => entry.id === input.lineId);
  if (!line) throw new KitShopError("Basket line not found", 404);
  await db.delete(kitBasketLines).where(eq(kitBasketLines.id, input.lineId));
  return getKitBasket(input);
}

export async function checkoutKitBasket(input: {
  actorUserId: string;
  playerId: string;
  idempotencyKey: string;
}) {
  const { player, team } = await requireGuardianChild(input.actorUserId, input.playerId);
  const [existing] = await db.select().from(kitOrders).where(and(
    eq(kitOrders.parentUserId, input.actorUserId),
    eq(kitOrders.idempotencyKey, input.idempotencyKey),
  )).limit(1);
  if (existing) return toOrderView(existing);

  const basket = await getKitBasket({ actorUserId: input.actorUserId, playerId: player.id });
  if (!basket.lines.length) throw new KitShopError("Add an item to the basket before checkout", 400);

  const allocation = await approvedSquadNumber(player.id, team.id);
  const orderId = `kord_${randomUUID()}`;
  const orderRef = kitOrderRef(orderId);
  const lineRows: Array<typeof kitOrderLines.$inferInsert> = [];
  let totalPence = 0;

  for (const line of basket.lines) {
    const { item, variants } = await loadItemWithVariants(line.itemId);
    if (item.status !== "active" || item.clubId !== team.clubId) {
      throw new KitShopError(`${item.name} is no longer available`, 409);
    }
    const variant = variants.find((entry: KitCatalogueVariant) => entry.id === line.variantId);
    if (!variant) throw new KitShopError("A basket size is no longer available", 409);
    if (item.fulfilmentMode === "stock" && (variant.stockQuantity ?? 0) < line.quantity) {
      throw new KitShopError(`${item.name} (${variant.sizeLabel}) does not have enough stock`, 409);
    }
    const squad = resolveSquadNumberPersonalisation({
      allowSquadNumber: item.allowSquadNumber,
      requestedNumber: line.personalisation.squadNumber,
      approvedNumber: allocation?.number ?? null,
    });
    if (!squad.ok) throw new KitShopError(squad.error, 400);
    const lineTotalPence = snapshotLineTotalPence({ unitPricePence: item.pricePence, quantity: line.quantity });
    totalPence += lineTotalPence;
    lineRows.push({
      id: `kol_${randomUUID()}`,
      orderId,
      itemId: item.id,
      variantId: variant.id,
      itemName: item.name,
      itemDescription: item.description,
      sizeLabel: variant.sizeLabel,
      quantity: line.quantity,
      unitPricePence: item.pricePence,
      lineTotalPence,
      fulfilmentMode: item.fulfilmentMode,
      initials: line.personalisation.initials || null,
      personalisedName: line.personalisation.name || null,
      squadNumber: squad.squadNumber,
      squadAllocationId: squad.squadNumber != null ? allocation?.id ?? null : null,
    });
  }

  const [order] = await db.transaction(async (tx: any) => {
    const [created] = await tx.insert(kitOrders).values({
      id: orderId,
      orderRef,
      clubId: team.clubId,
      parentUserId: input.actorUserId,
      playerId: player.id,
      teamId: team.id,
      paymentStatus: "pending_payment",
      fulfilmentStatus: "none",
      totalPence,
      amountPaidPence: 0,
      idempotencyKey: input.idempotencyKey,
    }).returning();
    await tx.insert(kitOrderLines).values(lineRows);
    await tx.insert(kitOrderStatusHistory).values({
      id: `khist_${randomUUID()}`,
      orderId,
      actorUserId: input.actorUserId,
      fromPaymentStatus: null,
      toPaymentStatus: "pending_payment",
      fromFulfilmentStatus: null,
      toFulfilmentStatus: "none",
      note: "Order placed",
    });
    await tx.delete(kitBasketLines).where(eq(kitBasketLines.basketId, basket.id));
    return [created];
  });

  return toOrderView(order);
}

export async function listKitOrdersForParent(input: { actorUserId: string }) {
  const orders: KitOrder[] = await db.select().from(kitOrders)
    .where(eq(kitOrders.parentUserId, input.actorUserId))
    .orderBy(desc(kitOrders.createdAt));
  return Promise.all(orders.map((order) => toOrderView(order)));
}

export async function getKitOrderForActor(input: { actorUserId: string; orderId: string }) {
  const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, input.orderId)).limit(1);
  if (!order) throw new KitShopError("Order not found", 404);
  if (order.parentUserId === input.actorUserId) return toOrderView(order);
  const actor = await loadActor(input.actorUserId);
  if (actor && actorHasClubPermission(actor, order.clubId, "kit.orders.view")) {
    return toOrderView(order);
  }
  throw new KitShopError("You cannot view this order", 403);
}

export async function listKitOrdersForStaff(input: {
  actorUserId: string;
  clubId: string;
  teamId?: string;
  status?: string;
  playerId?: string;
}) {
  await requireClubPermission(input.actorUserId, input.clubId, "kit.orders.view");
  const orders: KitOrder[] = await db.select().from(kitOrders).where(eq(kitOrders.clubId, input.clubId)).orderBy(desc(kitOrders.createdAt));
  const views = await Promise.all(orders.map((order) => toOrderView(order)));
  return views.filter((order) => {
    if (input.teamId && order.teamId !== input.teamId) return false;
    if (input.playerId && order.playerId !== input.playerId) return false;
    if (input.status && order.displayStatus !== input.status && order.paymentStatus !== input.status && order.fulfilmentStatus !== input.status) {
      return false;
    }
    return true;
  });
}

export async function updateKitOrderFulfilment(input: {
  actorUserId: string;
  orderId: string;
  fulfilmentStatus: "sent_to_supplier" | "ready_for_collection" | "dispatched" | "completed" | "cancelled";
}) {
  const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, input.orderId)).limit(1);
  if (!order) throw new KitShopError("Order not found", 404);
  await requireClubPermission(input.actorUserId, order.clubId, "kit.orders.manage");
  if (input.fulfilmentStatus === "cancelled") {
    return cancelKitOrder({ actorUserId: input.actorUserId, orderId: order.id, staff: true });
  }
  if (order.paymentStatus !== "paid") {
    throw new KitShopError("Only paid orders can move through fulfilment", 409);
  }
  if (!canTransitionKitFulfilment(order.fulfilmentStatus, input.fulfilmentStatus)) {
    throw new KitShopError("That fulfilment change is not allowed from the current status", 409);
  }
  const [updated] = await db.update(kitOrders).set({
    fulfilmentStatus: input.fulfilmentStatus,
    updatedAt: new Date(),
  }).where(eq(kitOrders.id, order.id)).returning();
  await writeHistory({
    order,
    actorUserId: input.actorUserId,
    toPaymentStatus: order.paymentStatus,
    toFulfilmentStatus: input.fulfilmentStatus,
  });
  const view = await toOrderView(updated);
  await sendParentEmail(
    updated,
    `Kit order ${updated.orderRef} is ${view.displayStatus.replace(/_/g, " ")}`,
    `Hi,\n\nYour kit order ${updated.orderRef} for ${view.playerName} is now ${view.displayStatus.replace(/_/g, " ")}.\n\nThanks,\nTeamHub`,
  );
  return view;
}

export async function cancelKitOrder(input: { actorUserId: string; orderId: string; staff?: boolean }) {
  const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, input.orderId)).limit(1);
  if (!order) throw new KitShopError("Order not found", 404);
  if (input.staff) {
    await requireClubPermission(input.actorUserId, order.clubId, "kit.orders.manage");
  } else if (order.parentUserId !== input.actorUserId) {
    throw new KitShopError("You can only cancel your own orders", 403);
  }
  if (order.paymentStatus === "paid") {
    throw new KitShopError("Paid orders must be refunded by club staff", 409);
  }
  if (order.paymentStatus !== "pending_payment") {
    throw new KitShopError("This order cannot be cancelled", 409);
  }
  const [updated] = await db.update(kitOrders).set({
    paymentStatus: "cancelled",
    fulfilmentStatus: "cancelled",
    cancelledAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(kitOrders.id, order.id)).returning();
  await writeHistory({
    order,
    actorUserId: input.actorUserId,
    toPaymentStatus: "cancelled",
    toFulfilmentStatus: "cancelled",
  });
  return toOrderView(updated);
}

async function createPendingKitPayment(input: {
  userId: string;
  orderId: string;
  amount: number;
  commissionBps: number;
  stripeAccountId: string | null;
  chargeType: "direct" | null;
  provider: "stripe" | "manual";
  mode: PaymentMode;
}) {
  const id = `pay_${randomUUID()}`;
  const { platformFeeAmount, clubNetAmount } = calculateCommission(input.amount, input.commissionBps);
  const [payment] = await db.insert(payments).values({
    id,
    kitOrderId: input.orderId,
    amount: input.amount,
    provider: input.provider,
    paymentMode: input.mode,
    providerSessionId: `pending_${id}`,
    stripeAccountId: input.stripeAccountId,
    chargeType: input.chargeType,
    status: "pending",
    paidByUserId: input.userId,
    commissionBps: input.commissionBps,
    platformFeeAmount,
    clubNetAmount,
  }).returning();
  return payment;
}

export async function createKitOrderPaymentIntent(input: { userId: string; orderId: string }) {
  const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, input.orderId)).limit(1);
  if (!order) throw new KitShopError("Order not found", 404);
  if (order.parentUserId !== input.userId) throw new KitShopError("You can only pay for your own orders", 403);
  if (order.paymentStatus !== "pending_payment") throw new KitShopError("This order is not awaiting payment", 409);
  const mode = getModeOrThrow();
  const credentials = await getStripeCredentials();
  const publishableKey = getRequiredPublicConfig(credentials);
  const stripe = new Stripe(credentials.secretKey);
  const stripeAccountId = await requireReadyDirectAccount(stripe, order.clubId, mode);
  const club = await storage.getClub(order.clubId);
  if (!club) throw new KitShopError("Club not found", 404);
  const payment = await createPendingKitPayment({
    userId: input.userId,
    orderId: order.id,
    amount: order.totalPence,
    commissionBps: club.platformFeeBps || 0,
    stripeAccountId,
    chargeType: "direct",
    provider: "stripe",
    mode,
  });
  const { platformFeeAmount } = calculateCommission(order.totalPence, club.platformFeeBps || 0);
  const accountRequestOptions = directAccountOptions(stripeAccountId);
  const player = await storage.getPlayer(order.playerId);
  const intent = await stripe.paymentIntents.create(buildDirectPaymentIntentParams({
    amount: order.totalPence,
    currency: "gbp",
    receiptEmail: (await storage.getUser(input.userId))?.email || undefined,
    saveForLater: false,
    platformFeeAmount,
    description: `Kit order ${order.orderRef} · ${player?.name || "Player"} · ${club.name}`,
    metadata: {
      paymentRecordId: payment.id,
      kitOrderId: order.id,
      clubId: order.clubId,
      playerId: order.playerId,
      payerUserId: input.userId,
      paymentScope: "kit_order",
    },
  }), {
    ...accountRequestOptions,
    idempotencyKey: `teamhub-kit-${payment.id}`,
  });
  if (!intent.client_secret) throw new KitShopError("STRIPE_PAYMENT_INTENT_SECRET_MISSING", 500);
  await db.update(payments).set({
    providerSessionId: intent.id,
    providerPaymentId: intent.id,
  }).where(eq(payments.id, payment.id));
  return {
    paymentId: payment.id,
    paymentIntentClientSecret: intent.client_secret,
    publishableKey,
    stripeAccountId,
    amountPence: order.totalPence,
  };
}

export async function settleVerifiedKitPayment(input: {
  paymentId: string;
  providerPaymentId: string;
  receiptUrl?: string | null;
  stripeProcessingFeeAmount?: number;
}) {
  const before = await storage.getPayment(input.paymentId);
  await finalizeStripePayment({
    paymentId: input.paymentId,
    providerPaymentId: input.providerPaymentId,
    receiptUrl: input.receiptUrl,
    stripeProcessingFeeAmount: input.stripeProcessingFeeAmount,
  });
  const finalized = await storage.getPayment(input.paymentId);
  if (before && before.status !== "succeeded" && finalized?.status === "succeeded" && finalized.kitOrderId) {
    const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, finalized.kitOrderId)).limit(1);
    if (order?.paymentStatus === "paid") {
      const view = await toOrderView(order);
      await sendParentEmail(
        order,
        `Receipt for kit order ${order.orderRef}`,
        `Hi,\n\nWe received ${formatPounds(order.amountPaidPence)} for ${view.playerName}'s kit order ${order.orderRef}.\n\nThanks,\nTeamHub`,
      );
    }
  }
  return finalized;
}

export async function markKitOrderPaid(orderId: string, amountPence: number) {
  const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, orderId)).limit(1);
  if (!order) return null;
  if (order.paymentStatus === "paid") return order;
  if (order.paymentStatus !== "pending_payment") return order;

  const lines = await db.select().from(kitOrderLines).where(eq(kitOrderLines.orderId, order.id));
  await db.transaction(async (tx: any) => {
    await tx.execute(sql`select id from kit_orders where id = ${order.id} for update`);
    const [current] = await tx.select().from(kitOrders).where(eq(kitOrders.id, order.id));
    if (!current || current.paymentStatus === "paid") return;
    for (const line of lines) {
      if (line.fulfilmentMode !== "stock" || !line.variantId) continue;
      await tx.execute(sql`select id from kit_catalogue_variants where id = ${line.variantId} for update`);
      const [variant] = await tx.select().from(kitCatalogueVariants).where(eq(kitCatalogueVariants.id, line.variantId));
      if (!variant) continue;
      const nextStock = Math.max(0, (variant.stockQuantity ?? 0) - line.quantity);
      await tx.update(kitCatalogueVariants).set({ stockQuantity: nextStock }).where(eq(kitCatalogueVariants.id, variant.id));
    }
    await tx.update(kitOrders).set({
      paymentStatus: "paid",
      fulfilmentStatus: "awaiting_fulfilment",
      amountPaidPence: amountPence,
      paidAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(kitOrders.id, order.id));
    await tx.insert(kitOrderStatusHistory).values({
      id: `khist_${randomUUID()}`,
      orderId: order.id,
      actorUserId: order.parentUserId,
      fromPaymentStatus: current.paymentStatus,
      toPaymentStatus: "paid",
      fromFulfilmentStatus: current.fulfilmentStatus,
      toFulfilmentStatus: "awaiting_fulfilment",
      note: "Verified payment recorded",
    });
  });

  const [paid] = await db.select().from(kitOrders).where(eq(kitOrders.id, order.id));
  if (paid?.paymentStatus === "paid" && order.paymentStatus !== "paid") {
    const view = await toOrderView(paid);
    await sendParentEmail(
      paid,
      `Receipt for kit order ${paid.orderRef}`,
      `Hi,\n\nWe received ${formatPounds(paid.amountPaidPence)} for ${view.playerName}'s kit order ${paid.orderRef}.\n\nThanks,\nTeamHub`,
    );
  }
  return paid;
}

export async function markKitOrderRefunded(orderId: string) {
  const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, orderId)).limit(1);
  if (!order || order.paymentStatus === "refunded") return order ?? null;
  const [updated] = await db.update(kitOrders).set({
    paymentStatus: "refunded",
    fulfilmentStatus: "cancelled",
    updatedAt: new Date(),
  }).where(eq(kitOrders.id, order.id)).returning();
  await writeHistory({
    order,
    toPaymentStatus: "refunded",
    toFulfilmentStatus: "cancelled",
    note: "Payment refunded",
  });
  if (updated) {
    await sendParentEmail(
      updated,
      `Kit order ${updated.orderRef} refunded`,
      `Hi,\n\nKit order ${updated.orderRef} has been refunded.\n\nThanks,\nTeamHub`,
    );
  }
  return updated;
}

export async function processMockKitPayment(input: {
  userId: string;
  orderId: string;
  outcome: "success" | "failure";
}) {
  if (!areMockPaymentsEnabled()) {
    throw new KitShopError("Mock payments are not available", 403);
  }
  const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, input.orderId)).limit(1);
  if (!order) throw new KitShopError("Order not found", 404);
  if (order.parentUserId !== input.userId) throw new KitShopError("You can only pay for your own orders", 403);
  if (order.paymentStatus !== "pending_payment") throw new KitShopError("This order is not awaiting payment", 409);
  const club = await storage.getClub(order.clubId);
  const payment = await createPendingKitPayment({
    userId: input.userId,
    orderId: order.id,
    amount: order.totalPence,
    commissionBps: club?.platformFeeBps || 0,
    stripeAccountId: null,
    chargeType: null,
    provider: "manual",
    mode: "test",
  });
  const outcome = calculateMockPaymentOutcome({
    amount: order.totalPence,
    outcome: input.outcome,
    commissionBps: club?.platformFeeBps || 0,
  });
  if (outcome.status === "failed") {
    await db.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
    await sendParentEmail(
      order,
      `Kit payment failed for order ${order.orderRef}`,
      `Hi,\n\nThe payment for kit order ${order.orderRef} did not go through. The order is still awaiting payment.\n\nThanks,\nTeamHub`,
    );
    return { ...payment, status: "failed" as const };
  }
  await db.update(payments).set({
    provider: "manual",
    commissionBps: outcome.commissionBps,
    platformFeeAmount: outcome.platformFeeAmount,
    clubNetAmount: outcome.clubNetAmount,
  }).where(eq(payments.id, payment.id));
  return settleVerifiedKitPayment({
    paymentId: payment.id,
    providerPaymentId: `mock_${payment.id}`,
  });
}

export async function exportKitSupplierCsv(input: { actorUserId: string; clubId: string; teamId?: string }) {
  await requireClubPermission(input.actorUserId, input.clubId, "kit.export");
  const orders: KitOrder[] = await db.select().from(kitOrders).where(and(
    eq(kitOrders.clubId, input.clubId),
    eq(kitOrders.paymentStatus, "paid"),
  ));
  const scoped = input.teamId ? orders.filter((order) => order.teamId === input.teamId) : orders;
  const orderIds = scoped.map((order) => order.id);
  const lines: KitOrderLine[] = orderIds.length
    ? await db.select().from(kitOrderLines).where(inArray(kitOrderLines.orderId, orderIds))
    : [];
  const headers = ["item", "size", "personalisation", "quantity", "child", "team", "orderRef"];
  const rows: string[][] = [];
  for (const line of lines) {
    const order = scoped.find((entry: KitOrder) => entry.id === line.orderId);
    if (!order) continue;
    const player = await storage.getPlayer(order.playerId);
    const team = await storage.getTeam(order.teamId);
    rows.push([
      line.itemName,
      line.sizeLabel,
      formatPersonalisation({
        initials: line.initials,
        name: line.personalisedName,
        squadNumber: line.squadNumber,
      }),
      String(line.quantity),
      player?.name || "",
      team?.name || "",
      order.orderRef,
    ]);
  }
  const generatedAt = new Date().toISOString();
  const csv = [
    `# report: kit_orders`,
    `# generatedAt: ${generatedAt}`,
    `# clubId: ${input.clubId}`,
    `# teamId: ${input.teamId || ""}`,
    `# rowCount: ${rows.length}`,
    headers.map(csvEscape).join(","),
    ...rows.map((row) => row.map(csvEscape).join(",")),
  ].join("\n");
  const auditId = `aex_${randomUUID()}`;
  await db.insert(adminExportAudits).values({
    id: auditId,
    actorUserId: input.actorUserId,
    clubId: input.clubId,
    reportType: "kit_orders",
    fieldScope: "general",
    filters: { clubId: input.clubId, teamId: input.teamId || null, programme: null, season: null },
    rowCount: rows.length,
  });
  return {
    csv,
    rowCount: rows.length,
    auditId,
    generatedAt,
    filename: `kit-supplier-${generatedAt.slice(0, 10)}.csv`,
  };
}

export async function listClubKitOrdersForAdmin(clubId: string, teamIds?: string[]) {
  const orders: KitOrder[] = await db.select().from(kitOrders).where(eq(kitOrders.clubId, clubId));
  const scoped = teamIds?.length ? orders.filter((order) => teamIds.includes(order.teamId)) : orders;
  return Promise.all(scoped.map((order) => toOrderView(order)));
}

export async function refundKitOrder(input: { actorUserId: string; orderId: string }) {
  const [order] = await db.select().from(kitOrders).where(eq(kitOrders.id, input.orderId)).limit(1);
  if (!order) throw new KitShopError("Order not found", 404);
  await requireClubPermission(input.actorUserId, order.clubId, "kit.orders.manage");
  if (order.paymentStatus !== "paid") throw new KitShopError("Only paid orders can be refunded", 409);
  const [payment] = await db.select().from(payments).where(and(
    eq(payments.kitOrderId, order.id),
    eq(payments.status, "succeeded"),
  )).limit(1);
  if (payment) {
    await db.update(payments).set({
      status: "refunded",
      refundedAmount: payment.amount,
    }).where(eq(payments.id, payment.id));
  }
  return markKitOrderRefunded(order.id);
}
