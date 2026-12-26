import type { Express } from "express";
import {
  createMembershipBoltOnSchema,
  createMembershipPackageSchema,
  membershipChangeSchema,
  membershipSelectionSchema,
  updateMembershipBoltOnSchema,
  updateMembershipPackageSchema,
} from "@shared/schema";
import {
  MembershipPackageError,
  archiveMembershipBoltOn,
  archiveMembershipPackage,
  cancelMembershipSubscription,
  changeMembershipPackage,
  createMembershipBoltOn,
  createMembershipPackage,
  getChildEntitlements,
  getParentMembershipDashboard,
  listClubMembershipBoltOns,
  listClubMembershipPackages,
  listClubMembershipSubscriptions,
  listPublishedOffersForPlayer,
  pauseMembershipSubscription,
  previewMembershipSelection,
  publishMembershipBoltOn,
  publishMembershipPackage,
  resumeMembershipSubscription,
  selectMembershipPackage,
  updateMembershipBoltOn,
  updateMembershipPackage,
} from "./services/membershipPackageService";

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function sendError(res: any, error: unknown) {
  if (error instanceof MembershipPackageError) {
    return res.status(error.statusCode).json({ success: false, error: error.message });
  }
  console.error("Membership package route failed");
  return res.status(500).json({ success: false, error: "Request failed" });
}

function requireActor(req: any, res: any): string | null {
  const userId = actorId(req);
  if (!userId) {
    res.status(401).json({ success: false, error: "Unauthorized" });
    return null;
  }
  return userId;
}

export function registerMembershipPackageRoutes(app: Express) {
  app.get("/api/clubs/:clubId/membership-packages", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({ success: true, packages: await listClubMembershipPackages(userId, req.params.clubId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/clubs/:clubId/membership-packages", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = createMembershipPackageSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid package" });
    }
    try {
      const created = await createMembershipPackage({
        actorUserId: userId,
        clubId: req.params.clubId,
        ...parsed.data,
      });
      res.status(201).json({ success: true, package: created });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put("/api/membership-packages/:packageId", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = updateMembershipPackageSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid package" });
    }
    try {
      const updated = await updateMembershipPackage({
        actorUserId: userId,
        packageId: req.params.packageId,
        ...parsed.data,
      });
      res.json({ success: true, package: updated });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-packages/:packageId/publish", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        package: await publishMembershipPackage({ actorUserId: userId, packageId: req.params.packageId }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-packages/:packageId/archive", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        package: await archiveMembershipPackage({ actorUserId: userId, packageId: req.params.packageId }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/clubs/:clubId/membership-bolt-ons", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({ success: true, boltOns: await listClubMembershipBoltOns(userId, req.params.clubId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/clubs/:clubId/membership-bolt-ons", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = createMembershipBoltOnSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid bolt-on" });
    }
    try {
      const created = await createMembershipBoltOn({
        actorUserId: userId,
        clubId: req.params.clubId,
        ...parsed.data,
      });
      res.status(201).json({ success: true, boltOn: created });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put("/api/membership-bolt-ons/:boltOnId", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = updateMembershipBoltOnSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid bolt-on" });
    }
    try {
      res.json({
        success: true,
        boltOn: await updateMembershipBoltOn({
          actorUserId: userId,
          boltOnId: req.params.boltOnId,
          ...parsed.data,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-bolt-ons/:boltOnId/publish", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        boltOn: await publishMembershipBoltOn({ actorUserId: userId, boltOnId: req.params.boltOnId }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-bolt-ons/:boltOnId/archive", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        boltOn: await archiveMembershipBoltOn({ actorUserId: userId, boltOnId: req.params.boltOnId }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/clubs/:clubId/membership-subscriptions", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        subscriptions: await listClubMembershipSubscriptions({ actorUserId: userId, clubId: req.params.clubId }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/players/:playerId/membership-offers", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const programme = typeof req.query.programme === "string" ? req.query.programme : undefined;
      res.json({
        success: true,
        offers: await listPublishedOffersForPlayer({
          actorUserId: userId,
          playerId: req.params.playerId,
          programme,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/players/:playerId/membership-preview", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = membershipSelectionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid selection" });
    }
    try {
      res.json({
        success: true,
        preview: await previewMembershipSelection({
          actorUserId: userId,
          playerId: req.params.playerId,
          packageId: parsed.data.packageId,
          boltOnIds: parsed.data.boltOnIds,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/players/:playerId/membership-subscriptions", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = membershipSelectionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid selection" });
    }
    try {
      const subscription = await selectMembershipPackage({
        actorUserId: userId,
        playerId: req.params.playerId,
        packageId: parsed.data.packageId,
        boltOnIds: parsed.data.boltOnIds,
      });
      res.status(201).json({ success: true, subscription });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/memberships/mine", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({ success: true, dashboard: await getParentMembershipDashboard(userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/players/:playerId/entitlements", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        entitlements: await getChildEntitlements({ actorUserId: userId, playerId: req.params.playerId }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-subscriptions/:subscriptionId/pause", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        subscription: await pauseMembershipSubscription({
          actorUserId: userId,
          subscriptionId: req.params.subscriptionId,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-subscriptions/:subscriptionId/resume", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        subscription: await resumeMembershipSubscription({
          actorUserId: userId,
          subscriptionId: req.params.subscriptionId,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-subscriptions/:subscriptionId/cancel", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      res.json({
        success: true,
        subscription: await cancelMembershipSubscription({
          actorUserId: userId,
          subscriptionId: req.params.subscriptionId,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/membership-subscriptions/:subscriptionId/change", async (req: any, res) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    const parsed = membershipChangeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid package change" });
    }
    try {
      res.json({
        success: true,
        subscription: await changeMembershipPackage({
          actorUserId: userId,
          subscriptionId: req.params.subscriptionId,
          packageId: parsed.data.packageId,
          boltOnIds: parsed.data.boltOnIds,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });
}
