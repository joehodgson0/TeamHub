import type { Express } from "express";
import {
  membershipCollectDueSchema,
  membershipEntitlementGatesSchema,
  membershipMockPaySchema,
  membershipPayFirstSchema,
  membershipSavedCardConfirmSchema,
  membershipSavedCardSetupSchema,
} from "@shared/schema";
import { areMockPaymentsEnabled } from "./paymentEnvironment";
import {
  MembershipPaymentError,
  collectDueMembershipInstalments,
  confirmSavedCardSetup,
  createMembershipFirstInstalmentIntent,
  createSavedCardSetup,
  getSavedCardStatus,
  processMockMembershipPayment,
} from "./services/membershipPaymentService";
import { runMembershipPaymentSweep } from "./services/membershipPaymentReminderService";
import {
  assertPlayerFeatureAccess,
  assertPlayerHasEntitlement,
  getClubEntitlementGates,
  updateClubEntitlementGates,
} from "./services/membershipEntitlementService";
import { MembershipPackageError } from "./services/membershipPackageService";
import { storage } from "./storage";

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
  if (error instanceof MembershipPaymentError || error instanceof MembershipPackageError) {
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

export function registerMembershipPaymentRoutes(app: Express) {
  app.post("/api/membership-subscriptions/:subscriptionId/pay-first", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = membershipPayFirstSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid payment request" });
    try {
      const intent = await createMembershipFirstInstalmentIntent({
        userId,
        subscriptionId: req.params.subscriptionId,
        amountPence: parsed.data.amountPence,
        saveForLater: parsed.data.saveForLater,
        consentToFutureCharges: parsed.data.consentToFutureCharges,
      });
      res.json({ success: true, ...intent });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-subscriptions/:subscriptionId/mock-pay", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    if (!areMockPaymentsEnabled()) {
      return res.status(403).json({ success: false, error: "Mock payments are not available" });
    }
    const parsed = membershipMockPaySchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid mock payment" });
    try {
      const payment = await processMockMembershipPayment({
        userId,
        subscriptionId: req.params.subscriptionId,
        outcome: parsed.data.outcome,
        amountPence: parsed.data.amountPence,
      });
      res.json({ success: true, payment });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/memberships/saved-card/setup", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = membershipSavedCardSetupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: "Saved cards require explicit consent" });
    }
    try {
      res.json({ success: true, ...(await createSavedCardSetup({ userId, ...parsed.data })) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/memberships/saved-card/confirm", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = membershipSavedCardConfirmSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid saved-card confirmation" });
    try {
      res.json({ success: true, savedCard: await confirmSavedCardSetup({ userId, ...parsed.data }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/memberships/saved-card", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const clubId = typeof req.query.clubId === "string" ? req.query.clubId : "";
    if (!clubId) return res.status(400).json({ success: false, error: "clubId is required" });
    try {
      res.json({ success: true, savedCard: await getSavedCardStatus(userId, clubId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/memberships/collect-due", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = membershipCollectDueSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid collection request" });
    try {
      const result = await collectDueMembershipInstalments({
        actorUserId: userId,
        clubId: parsed.data.clubId,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/memberships/reminders/run-now", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const user = await storage.getUser(userId);
    if (!user?.roles?.includes("admin") && !user?.roles?.includes("clubManager")) {
      return res.status(403).json({ success: false, error: "Club staff access required" });
    }
    try {
      res.json({ success: true, ...(await runMembershipPaymentSweep()) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/clubs/:clubId/membership-entitlement-gates", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({ success: true, gates: await getClubEntitlementGates(req.params.clubId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put("/api/clubs/:clubId/membership-entitlement-gates", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = membershipEntitlementGatesSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ success: false, error: "Invalid entitlement gates" });
    try {
      const gates = await updateClubEntitlementGates({
        actorUserId: userId,
        clubId: req.params.clubId,
        gates: parsed.data.gates,
      });
      res.json({ success: true, gates });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/players/:playerId/entitlements/:entitlementKey", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const result = await assertPlayerHasEntitlement({
        actorUserId: userId,
        playerId: req.params.playerId,
        entitlementKey: req.params.entitlementKey,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/players/:playerId/membership-access/:feature", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const player = await storage.getPlayer(req.params.playerId);
      if (!player) return res.status(404).json({ success: false, error: "Player not found" });
      const team = await storage.getTeam(player.teamId);
      if (!team) return res.status(404).json({ success: false, error: "Team not found" });
      const result = await assertPlayerFeatureAccess({
        actorUserId: userId,
        playerId: req.params.playerId,
        clubId: team.clubId,
        feature: req.params.feature,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      sendError(res, error);
    }
  });
}
