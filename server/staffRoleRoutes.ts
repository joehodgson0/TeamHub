import type { Express } from "express";
import { staffRoleAssignmentSchema, staffRoleRemovalSchema } from "@shared/schema";
import {
  StaffRoleError,
  assignStaffRole,
  assignableStaffRoles,
  listClubStaff,
  listStaffRoleAudits,
  removeStaffRole,
} from "./services/staffRoleService";

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function sendError(res: any, error: unknown) {
  if (error instanceof StaffRoleError) {
    return res.status(error.statusCode).json({ success: false, error: error.message });
  }
  console.error("Staff role route failed");
  return res.status(500).json({ success: false, error: "Request failed" });
}

export function registerStaffRoleRoutes(app: Express) {
  app.get("/api/clubs/:clubId/staff", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const listed = await listClubStaff(req.params.clubId, userId);
      res.json({
        success: true,
        staff: listed.staff,
        teams: listed.teams,
        assignableRoles: assignableStaffRoles(),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/clubs/:clubId/staff/audits", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, audits: await listStaffRoleAudits(req.params.clubId, userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/clubs/:clubId/staff", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = staffRoleAssignmentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid staff assignment" });
    }
    try {
      const result = await assignStaffRole({
        actorUserId: userId,
        clubId: req.params.clubId,
        role: parsed.data.role,
        userId: parsed.data.userId,
        email: parsed.data.email,
        teamIds: parsed.data.teamIds,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.delete("/api/clubs/:clubId/staff", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = staffRoleRemovalSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid staff removal" });
    }
    try {
      const result = await removeStaffRole({
        actorUserId: userId,
        clubId: req.params.clubId,
        userId: parsed.data.userId,
        role: parsed.data.role,
        teamId: parsed.data.teamId,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      sendError(res, error);
    }
  });
}
