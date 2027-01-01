import type { Express } from "express";
import {
  kitBasketLineSchema,
  kitCatalogueItemInputSchema,
  kitCatalogueItemUpdateSchema,
  kitCheckoutSchema,
  kitFulfilmentUpdateSchema,
  kitMockPaySchema,
  kitStaffOrderQuerySchema,
} from "@shared/schema";
import { areMockPaymentsEnabled } from "./paymentEnvironment";
import {
  KitShopError,
  addKitBasketLine,
  archiveKitCatalogueItem,
  cancelKitOrder,
  checkoutKitBasket,
  createKitCatalogueItem,
  createKitOrderPaymentIntent,
  exportKitSupplierCsv,
  getKitBasket,
  getKitOrderForActor,
  listKitCatalogueForParent,
  listKitCatalogueForStaff,
  listKitOrdersForParent,
  listKitOrdersForStaff,
  processMockKitPayment,
  refundKitOrder,
  removeKitBasketLine,
  updateKitCatalogueItem,
  updateKitOrderFulfilment,
} from "./services/kitShopService";
import { loadActor } from "./services/clubAccess";

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function requireActor(req: any, res: any): string | null {
  const userId = actorId(req);
  if (!userId) {
    res.status(401).json({ success: false, error: "Unauthorized" });
    return null;
  }
  return userId;
}

function sendError(res: any, error: unknown) {
  if (error instanceof KitShopError) {
    return res.status(error.statusCode).json({ success: false, error: error.message });
  }
  const code = error instanceof Error ? error.message : "REQUEST_FAILED";
  const status = code.includes("NOT_READY") || code.includes("NOT_CONFIGURED") || code.includes("DISABLED")
    ? 409
    : 500;
  return res.status(status).json({
    success: false,
    error: status === 409
      ? "Stripe checkout is not ready. Please try again later."
      : "Request failed",
  });
}

async function actorClubId(userId: string, requested?: string) {
  const actor = await loadActor(userId);
  return requested || actor?.activeClubId || actor?.clubId || "";
}

export function registerKitShopRoutes(app: Express) {
  app.get("/api/kit/catalogue", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const playerId = typeof req.query.playerId === "string" ? req.query.playerId : "";
    if (!playerId) return res.status(400).json({ success: false, error: "playerId is required" });
    try {
      res.json({ success: true, ...(await listKitCatalogueForParent({ actorUserId: userId, playerId })) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/kit/staff/catalogue", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const clubId = await actorClubId(userId, typeof req.query.clubId === "string" ? req.query.clubId : undefined);
      if (!clubId) return res.status(400).json({ success: false, error: "Club scope is required" });
      res.json({ success: true, ...(await listKitCatalogueForStaff({ actorUserId: userId, clubId })) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/catalogue", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = kitCatalogueItemInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid catalogue item" });
    try {
      const item = await createKitCatalogueItem({ actorUserId: userId, ...parsed.data });
      res.json({ success: true, item });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.patch("/api/kit/catalogue/:itemId", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = kitCatalogueItemUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid catalogue update" });
    try {
      const item = await updateKitCatalogueItem({ actorUserId: userId, itemId: req.params.itemId, ...parsed.data });
      res.json({ success: true, item });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/catalogue/:itemId/archive", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const item = await archiveKitCatalogueItem({ actorUserId: userId, itemId: req.params.itemId });
      res.json({ success: true, item });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/kit/basket", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const playerId = typeof req.query.playerId === "string" ? req.query.playerId : "";
    if (!playerId) return res.status(400).json({ success: false, error: "playerId is required" });
    try {
      res.json({ success: true, basket: await getKitBasket({ actorUserId: userId, playerId }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/basket/lines", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = kitBasketLineSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid basket line" });
    try {
      const basket = await addKitBasketLine({ actorUserId: userId, ...parsed.data });
      res.json({ success: true, basket });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.delete("/api/kit/basket/lines/:lineId", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const playerId = typeof req.query.playerId === "string" ? req.query.playerId : "";
    if (!playerId) return res.status(400).json({ success: false, error: "playerId is required" });
    try {
      const basket = await removeKitBasketLine({ actorUserId: userId, playerId, lineId: req.params.lineId });
      res.json({ success: true, basket });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/checkout", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = kitCheckoutSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid checkout" });
    try {
      const order = await checkoutKitBasket({ actorUserId: userId, ...parsed.data });
      res.json({ success: true, order });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/kit/orders", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({ success: true, orders: await listKitOrdersForParent({ actorUserId: userId }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/kit/orders/:orderId", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({ success: true, order: await getKitOrderForActor({ actorUserId: userId, orderId: req.params.orderId }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/orders/:orderId/cancel", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({ success: true, order: await cancelKitOrder({ actorUserId: userId, orderId: req.params.orderId }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/orders/:orderId/pay", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const intent = await createKitOrderPaymentIntent({ userId, orderId: req.params.orderId });
      res.json({ success: true, ...intent });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/orders/:orderId/mock-pay", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    if (!areMockPaymentsEnabled()) {
      return res.status(403).json({ success: false, error: "Mock payments are not available" });
    }
    const parsed = kitMockPaySchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid mock payment" });
    try {
      const payment = await processMockKitPayment({
        userId,
        orderId: req.params.orderId,
        outcome: parsed.data.outcome,
      });
      res.json({ success: true, payment });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/kit/staff/orders", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = kitStaffOrderQuerySchema.safeParse({
      clubId: typeof req.query.clubId === "string" ? req.query.clubId : undefined,
      teamId: typeof req.query.teamId === "string" ? req.query.teamId : undefined,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      playerId: typeof req.query.playerId === "string" ? req.query.playerId : undefined,
    });
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid order filters" });
    try {
      const clubId = await actorClubId(userId, parsed.data.clubId);
      if (!clubId) return res.status(400).json({ success: false, error: "Club scope is required" });
      const orders = await listKitOrdersForStaff({ actorUserId: userId, clubId, ...parsed.data });
      res.json({ success: true, orders });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/staff/orders/:orderId/fulfilment", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = kitFulfilmentUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid fulfilment status" });
    try {
      const order = await updateKitOrderFulfilment({
        actorUserId: userId,
        orderId: req.params.orderId,
        fulfilmentStatus: parsed.data.fulfilmentStatus,
      });
      res.json({ success: true, order });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/kit/staff/orders/:orderId/refund", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const order = await refundKitOrder({ actorUserId: userId, orderId: req.params.orderId });
      res.json({ success: true, order });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/kit/staff/supplier-export", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const clubId = await actorClubId(userId, typeof req.query.clubId === "string" ? req.query.clubId : undefined);
      if (!clubId) return res.status(400).json({ success: false, error: "Club scope is required" });
      const exported = await exportKitSupplierCsv({
        actorUserId: userId,
        clubId,
        teamId: typeof req.query.teamId === "string" ? req.query.teamId : undefined,
      });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`);
      res.setHeader("X-Export-Audit-Id", exported.auditId);
      res.send(exported.csv);
    } catch (error) {
      sendError(res, error);
    }
  });
}
