import type { Express } from "express";
import {
  consentResponseRequestSchema,
  createClubPolicySchema,
  paymentWaiverRequestSchema,
  publishClubPolicyVersionSchema,
  registrationDraftSchema,
  startPlayerRegistrationSchema,
  trialExpirySettingsSchema,
} from "@shared/schema";
import { RegistrationError } from "./services/registrationErrors";
import {
  acceptClubPolicy,
  createClubPolicy,
  getClubConsentOverview,
  getOutstandingConsentForParent,
  getPlayerConsentHistory,
  listClubPolicies,
  publishClubPolicyVersion,
} from "./services/consentService";
import {
  getClubRegistrationReadiness,
  getParentRegistrationDashboard,
  getRegistrationForActor,
  getTeamRegistrationReadiness,
  promoteTrialist,
  recordPaymentWaiver,
  saveRegistrationDraft,
  startPlayerRegistration,
  updateClubTrialExpiry,
} from "./services/registrationService";

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function sendError(res: any, error: unknown) {
  if (error instanceof RegistrationError) {
    return res.status(error.statusCode).json({
      success: false,
      error: error.message,
      missing: error.missing,
    });
  }
  console.error("Registration route failed");
  return res.status(500).json({ success: false, error: "Request failed" });
}

export function registerRegistrationRoutes(app: Express) {
  app.get("/api/registrations/mine", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, registrations: await getParentRegistrationDashboard(userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/registrations", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = startPlayerRegistrationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid registration" });
    }
    try {
      const result = await startPlayerRegistration({
        parentUserId: userId,
        name: parsed.data.name,
        dateOfBirth: parsed.data.dateOfBirth,
        teamCode: parsed.data.teamCode,
      });
      res.status(201).json({ success: true, ...result });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/registrations/:playerId", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, ...(await getRegistrationForActor(req.params.playerId, userId)) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put("/api/registrations/:playerId/draft", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = registrationDraftSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid draft" });
    }
    try {
      const registration = await saveRegistrationDraft({
        playerId: req.params.playerId,
        actorUserId: userId,
        draft: parsed.data,
      });
      res.json({ success: true, registration });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/registrations/:playerId/promote", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const registration = await promoteTrialist({ playerId: req.params.playerId, actorUserId: userId });
      res.json({ success: true, registration });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/registrations/:playerId/waiver", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = paymentWaiverRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: "Enter a waiver reason" });
    }
    try {
      const waiver = await recordPaymentWaiver({
        playerId: req.params.playerId,
        actorUserId: userId,
        reason: parsed.data.reason,
      });
      res.json({ success: true, waiver });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/clubs/:clubId/registrations", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, registrations: await getClubRegistrationReadiness(req.params.clubId, userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/teams/:teamId/registrations", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, registrations: await getTeamRegistrationReadiness(req.params.teamId, userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/clubs/:clubId/policies", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, policies: await listClubPolicies(req.params.clubId, userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/clubs/:clubId/policies", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = createClubPolicySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid policy" });
    }
    try {
      const created = await createClubPolicy({
        clubId: req.params.clubId,
        actorUserId: userId,
        ...parsed.data,
      });
      res.status(201).json({ success: true, ...created });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/policies/:policyId/versions", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = publishClubPolicyVersionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid policy version" });
    }
    try {
      const published = await publishClubPolicyVersion({
        policyId: req.params.policyId,
        actorUserId: userId,
        ...parsed.data,
      });
      res.json({ success: true, ...published });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/players/:playerId/consent", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, ...(await getPlayerConsentHistory({ playerId: req.params.playerId, actorUserId: userId })) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/players/:playerId/consent", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = consentResponseRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: "Choose accept or decline" });
    }
    try {
      const response = await acceptClubPolicy({
        playerId: req.params.playerId,
        actorUserId: userId,
        policyId: parsed.data.policyId,
        response: parsed.data.response,
      });
      res.json({ success: true, response });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/consent/outstanding", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, outstanding: await getOutstandingConsentForParent(userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/clubs/:clubId/consent", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      res.json({ success: true, rows: await getClubConsentOverview(req.params.clubId, userId) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put("/api/clubs/:clubId/trial-expiry", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = trialExpirySettingsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: "Trial expiry must be a positive number of days or empty" });
    }
    try {
      const club = await updateClubTrialExpiry({
        clubId: req.params.clubId,
        actorUserId: userId,
        trialExpiryDays: parsed.data.trialExpiryDays,
      });
      res.json({ success: true, club });
    } catch (error) {
      sendError(res, error);
    }
  });
}
