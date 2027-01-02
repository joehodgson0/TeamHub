import type { Express } from "express";
import {
  notificationPreferencesSchema,
  registerPushTokenSchema,
  unregisterPushTokenSchema,
} from "@shared/schema";
import {
  PushNotificationError,
  getNotificationPreferences,
  registerDevicePushToken,
  unregisterDevicePushToken,
  updateNotificationPreferences,
} from "./services/pushNotificationService";

const tokenRequests = new Map<string, { count: number; resetAt: number }>();
const TOKEN_WINDOW_MS = 60 * 60 * 1000;
const TOKEN_MAX_REQUESTS = 30;

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function sendError(res: any, error: unknown) {
  if (error instanceof PushNotificationError) {
    return res.status(error.statusCode).json({ success: false, error: error.message });
  }
  console.error("Push notification route failed");
  return res.status(500).json({ success: false, error: "Request failed" });
}

function allowTokenWrite(userId: string): boolean {
  const now = Date.now();
  const current = tokenRequests.get(userId);
  if (!current || current.resetAt <= now) {
    tokenRequests.set(userId, { count: 1, resetAt: now + TOKEN_WINDOW_MS });
    return true;
  }
  if (current.count >= TOKEN_MAX_REQUESTS) return false;
  current.count += 1;
  return true;
}

export function registerPushNotificationRoutes(app: Express) {
  app.post("/api/push/tokens", async (req: any, res) => {
    try {
      const userId = actorId(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      if (!allowTokenWrite(userId)) {
        return res.status(429).json({ success: false, error: "Too many requests. Please try again later." });
      }
      const parsed = registerPushTokenSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: "A valid device ID, Expo push token and platform are required" });
      }
      const token = await registerDevicePushToken({
        actorUserId: userId,
        deviceId: parsed.data.deviceId,
        expoPushToken: parsed.data.expoPushToken,
        platform: parsed.data.platform,
      });
      res.json({
        success: true,
        token: {
          deviceId: token.deviceId,
          platform: token.platform,
        },
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.delete("/api/push/tokens", async (req: any, res) => {
    try {
      const userId = actorId(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const parsed = unregisterPushTokenSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: "A valid device ID is required" });
      }
      await unregisterDevicePushToken({
        actorUserId: userId,
        deviceId: parsed.data.deviceId,
      });
      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/push/preferences", async (req: any, res) => {
    try {
      const userId = actorId(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const preferences = await getNotificationPreferences(userId);
      res.json({ success: true, preferences });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put("/api/push/preferences", async (req: any, res) => {
    try {
      const userId = actorId(req);
      if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
      const parsed = notificationPreferencesSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: "Notification preferences are invalid" });
      }
      const preferences = await updateNotificationPreferences(userId, parsed.data);
      res.json({ success: true, preferences });
    } catch (error) {
      sendError(res, error);
    }
  });
}
