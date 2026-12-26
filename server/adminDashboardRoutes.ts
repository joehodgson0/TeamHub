import type { Express } from "express";
import { adminDashboardQuerySchema, adminExportQuerySchema } from "@shared/schema";
import {
  AdminDashboardError,
  exportAdminReport,
  getAdminDashboard,
} from "./services/adminDashboardService";

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function sendError(res: any, error: unknown) {
  if (error instanceof AdminDashboardError) {
    return res.status(error.statusCode).json({ success: false, error: error.message });
  }
  console.error("Administration route failed");
  return res.status(500).json({ success: false, error: "Request failed" });
}

export function registerAdminDashboardRoutes(app: Express) {
  app.get("/api/admin/dashboard", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = adminDashboardQuerySchema.safeParse({
      clubId: typeof req.query.clubId === "string" ? req.query.clubId : undefined,
      teamId: typeof req.query.teamId === "string" ? req.query.teamId : undefined,
      programme: typeof req.query.programme === "string" ? req.query.programme : undefined,
      season: typeof req.query.season === "string" ? req.query.season : undefined,
    });
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid dashboard filters" });
    }
    try {
      const dashboard = await getAdminDashboard({ actorUserId: userId, ...parsed.data });
      res.json({ success: true, dashboard });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/admin/exports", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = adminExportQuerySchema.safeParse({
      clubId: typeof req.query.clubId === "string" ? req.query.clubId : undefined,
      teamId: typeof req.query.teamId === "string" ? req.query.teamId : undefined,
      programme: typeof req.query.programme === "string" ? req.query.programme : undefined,
      season: typeof req.query.season === "string" ? req.query.season : undefined,
      report: typeof req.query.report === "string" ? req.query.report : undefined,
      fieldScope: typeof req.query.fieldScope === "string" ? req.query.fieldScope : undefined,
    });
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid export filters" });
    }
    try {
      const exported = await exportAdminReport({
        actorUserId: userId,
        clubId: parsed.data.clubId,
        teamId: parsed.data.teamId,
        programme: parsed.data.programme,
        season: parsed.data.season,
        reportType: parsed.data.report,
        fieldScope: parsed.data.fieldScope,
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
