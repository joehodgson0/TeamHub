import type { Express } from "express";
import { sendClubMessageSchema } from "@shared/schema";
import {
  MessagingError,
  getComposeOptions,
  getInboxMessage,
  getUnreadMessageCount,
  listInboxMessages,
  listMessageFeed,
  listSentMessages,
  markInboxMessageRead,
  sendClubMessage,
} from "./services/messagingService";
import { z } from "zod";

const feedQuerySchema = z.object({
  scope: z.enum(["all", "club", "team"]).optional(),
  teamId: z.string().min(1).optional(),
});

const sendRequests = new Map<string, { count: number; resetAt: number }>();
const SEND_WINDOW_MS = 60 * 60 * 1000;
const SEND_MAX_REQUESTS = 30;

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function sendError(res: any, error: unknown) {
  if (error instanceof MessagingError) {
    return res.status(error.statusCode).json({ success: false, error: error.message });
  }
  console.error("Messaging route failed");
  return res.status(500).json({ success: false, error: "Request failed" });
}

function allowSend(userId: string): boolean {
  const now = Date.now();
  const current = sendRequests.get(userId);
  if (!current || current.resetAt <= now) {
    sendRequests.set(userId, { count: 1, resetAt: now + SEND_WINDOW_MS });
    return true;
  }
  if (current.count >= SEND_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

export function registerMessagingRoutes(app: Express) {
  app.get("/api/messages/inbox", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const messages = await listInboxMessages(userId);
      res.json({ success: true, messages });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/messages/sent", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const messages = await listSentMessages(userId);
      res.json({ success: true, messages });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/messages/unread-count", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const unreadCount = await getUnreadMessageCount(userId);
      res.json({ success: true, unreadCount });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/messages/feed", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = feedQuerySchema.safeParse({
      scope: typeof req.query.scope === "string" ? req.query.scope : undefined,
      teamId: typeof req.query.teamId === "string" ? req.query.teamId : undefined,
    });
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid feed query" });
    }
    try {
      const messages = await listMessageFeed(userId, parsed.data);
      res.json({ success: true, messages });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/messages/compose-options", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const clubId = typeof req.query.clubId === "string" ? req.query.clubId : undefined;
      const options = await getComposeOptions(userId, clubId);
      res.json({ success: true, options });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/messages", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    if (!allowSend(userId)) {
      return res.status(429).json({ success: false, error: "Too many messages. Please try again later." });
    }
    const parsed = sendClubMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid message" });
    }
    try {
      const result = await sendClubMessage({ actorUserId: userId, ...parsed.data });
      res.status(201).json({ success: true, message: result });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/messages/:id", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const message = await getInboxMessage(userId, req.params.id);
      res.json({ success: true, message });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/messages/:id/read", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const message = await markInboxMessageRead(userId, req.params.id);
      res.json({ success: true, message });
    } catch (error) {
      sendError(res, error);
    }
  });
}
