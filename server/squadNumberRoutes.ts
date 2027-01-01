import type { Express } from "express";
import {
  squadNumberAmendSchema,
  squadNumberAssignSchema,
  squadNumberCarryOverSchema,
  squadNumberRangeSchema,
  squadNumberRequestSchema,
  squadNumberReserveSchema,
} from "@shared/schema";
import {
  SquadNumberError,
  amendSquadNumber,
  approveSquadNumberRequest,
  assignReservedSquadNumber,
  carryOverSquadNumber,
  getSquadNumberBoard,
  getSquadNumberRange,
  listSquadNumberTeamsForActor,
  rejectSquadNumberRequest,
  releaseSquadNumber,
  requestSquadNumber,
  reserveSquadNumber,
  updateSquadNumberRange,
} from "./services/squadNumberService";
import { loadActor } from "./services/clubAccess";

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function sendError(res: any, error: unknown) {
  if (error instanceof SquadNumberError) {
    return res.status(error.statusCode).json({ success: false, error: error.message });
  }
  console.error("Squad number route failed");
  return res.status(500).json({ success: false, error: "Request failed" });
}

export function registerSquadNumberRoutes(app: Express) {
  app.get("/api/squad-numbers/teams", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, teams: await listSquadNumberTeamsForActor(userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/teams/:teamId/squad-numbers", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const season = typeof req.query.season === "string" ? req.query.season : undefined;
      const board = await getSquadNumberBoard({ actorUserId: userId, teamId: req.params.teamId, season });
      res.json({ success: true, board });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/players/:playerId/squad-number-requests", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = squadNumberRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid squad number request" });
    }
    try {
      const allocation = await requestSquadNumber({
        actorUserId: userId,
        playerId: req.params.playerId,
        number: parsed.data.number,
        season: parsed.data.season,
      });
      res.status(201).json({ success: true, allocation });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/teams/:teamId/squad-numbers/reserve", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = squadNumberReserveSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid reservation" });
    }
    try {
      const allocation = await reserveSquadNumber({
        actorUserId: userId,
        teamId: req.params.teamId,
        number: parsed.data.number,
        playerId: parsed.data.playerId,
        season: parsed.data.season,
        notes: parsed.data.notes,
      });
      res.status(201).json({ success: true, allocation });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/squad-numbers/:allocationId/assign", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = squadNumberAssignSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Choose a child to attach" });
    }
    try {
      const allocation = await assignReservedSquadNumber({
        actorUserId: userId,
        allocationId: req.params.allocationId,
        playerId: parsed.data.playerId,
      });
      res.json({ success: true, allocation });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/squad-numbers/:allocationId/approve", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const allocation = await approveSquadNumberRequest({ actorUserId: userId, allocationId: req.params.allocationId });
      res.json({ success: true, allocation });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/squad-numbers/:allocationId/reject", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const allocation = await rejectSquadNumberRequest({ actorUserId: userId, allocationId: req.params.allocationId });
      res.json({ success: true, allocation });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/squad-numbers/:allocationId/amend", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = squadNumberAmendSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid squad number" });
    }
    try {
      const allocation = await amendSquadNumber({
        actorUserId: userId,
        allocationId: req.params.allocationId,
        number: parsed.data.number,
      });
      res.json({ success: true, allocation });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/squad-numbers/:allocationId/release", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const allocation = await releaseSquadNumber({ actorUserId: userId, allocationId: req.params.allocationId });
      res.json({ success: true, allocation });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/squad-numbers/:allocationId/carry-over", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = squadNumberCarryOverSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid season" });
    }
    try {
      const allocation = await carryOverSquadNumber({
        actorUserId: userId,
        allocationId: req.params.allocationId,
        season: parsed.data.season,
      });
      res.status(201).json({ success: true, allocation });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/clubs/:clubId/squad-number-range", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const actor = await loadActor(userId);
      const clubId = req.params.clubId;
      const belongs = actor?.clubMemberships?.some((membership) => membership.clubId === clubId)
        || actor?.clubId === clubId
        || actor?.activeClubId === clubId;
      if (!belongs) return res.status(403).json({ success: false, error: "You cannot view this club's squad-number range" });
      res.json({ success: true, range: await getSquadNumberRange(clubId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put("/api/clubs/:clubId/squad-number-range", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = squadNumberRangeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid squad-number range" });
    }
    try {
      const range = await updateSquadNumberRange({
        actorUserId: userId,
        clubId: req.params.clubId,
        min: parsed.data.min,
        max: parsed.data.max,
      });
      res.json({ success: true, range });
    } catch (error) {
      sendError(res, error);
    }
  });
}
