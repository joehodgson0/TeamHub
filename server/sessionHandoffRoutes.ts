import type { Express, Request, Response } from "express";
import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { sessions } from "@shared/schema";
import { readWebsiteSessionHandoff } from "./sessionHandoff";
import { getWebsiteOriginFromRequest } from "./websiteOrigins";

const handoffRequestSchema = z.object({
  token: z.string().min(40).max(2048),
}).strict();

const HANDOFF_SESSION_FIELDS = [
  "websiteAuthHandoffNonce",
  "websiteAuthHandoffOrigin",
  "websiteAuthHandoffExpiresAt",
  "websiteAuthReturnTo",
  "websiteAuthReturnExpiresAt",
];

function regenerateSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => error ? reject(error) : resolve());
  });
}

function saveSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save((error) => error ? reject(error) : resolve());
  });
}

export function registerSessionHandoffRoutes(app: Express) {
  app.post("/api/auth/session-handoff", async (req: Request, res: Response) => {
    const parsed = handoffRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: "Invalid sign-in handoff." });
    }

    const websiteOrigin = getWebsiteOriginFromRequest(req);
    if (!websiteOrigin) {
      return res.status(403).json({ success: false, error: "Website origin is not allowed." });
    }

    const secret = process.env.SESSION_SECRET;
    if (!secret) {
      return res.status(503).json({ success: false, error: "Sign-in handoff is not configured." });
    }

    const handoff = readWebsiteSessionHandoff(parsed.data.token, secret);
    if (!handoff || handoff.origin !== websiteOrigin) {
      return res.status(401).json({ success: false, error: "Sign-in handoff expired. Please sign in again." });
    }

    try {
      // Rotate the anonymous browser session before attaching the authenticated
      // one, so the handoff cannot preserve a session ID chosen by the browser.
      await regenerateSession(req);

      const [claimed] = await db.delete(sessions)
        .where(and(
          eq(sessions.sid, handoff.sessionId),
          gt(sessions.expire, new Date()),
          sql`${sessions.sess}->>'websiteAuthHandoffNonce' = ${handoff.nonce}`,
          sql`${sessions.sess}->>'websiteAuthHandoffOrigin' = ${handoff.origin}`,
          sql`${sessions.sess}->>'websiteAuthHandoffExpiresAt' = ${String(handoff.expiresAt)}`,
        ))
        .returning({ sess: sessions.sess });

      if (!claimed || !claimed.sess || typeof claimed.sess !== "object") {
        return res.status(401).json({ success: false, error: "Sign-in handoff expired. Please sign in again." });
      }

      const sessionData = { ...(claimed.sess as Record<string, unknown>) };
      delete sessionData.cookie;
      for (const field of HANDOFF_SESSION_FIELDS) delete sessionData[field];

      // Keep the new first-party cookie's secure/lax settings. Only copy the
      // authenticated Passport and TeamHub session data from the API login.
      Object.assign(req.session, sessionData);
      req.session.cookie.maxAge = 7 * 24 * 60 * 60 * 1000;
      await saveSession(req);

      return res.json({ success: true });
    } catch (error) {
      console.error("[auth-handoff] Unable to establish website session:", error);
      return res.status(500).json({ success: false, error: "Unable to complete sign-in." });
    }
  });
}
