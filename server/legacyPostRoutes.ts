import type { Express } from "express";
import { z } from "zod";
import {
  MessagingError,
  sendClubMessage,
} from "./services/messagingService";
import {
  listLegacyPostsForActor,
  listLegacyPostsForClub,
  listLegacyPostsForTeam,
  mapLegacyPostCreate,
} from "./services/postsMigrationService";

const legacyCreateSchema = z.object({
  type: z.enum(["kit_request", "player_request", "announcement"]),
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(8000),
  scope: z.enum(["team", "club"]),
  teamId: z.string().min(1).optional(),
});

function actorId(req: any): string | null {
  return req.session?.userId || req.user?.claims?.sub || null;
}

function sendError(res: any, error: unknown) {
  if (error instanceof MessagingError) {
    return res.status(error.statusCode).json({ success: false, error: error.message });
  }
  console.error("Legacy post route failed");
  return res.status(500).json({ success: false, error: "Request failed" });
}

const ONE_WAY_ERROR = "Posts have moved to Messages. Messages are one-way and cannot be edited or deleted here.";

export function registerLegacyPostRoutes(app: Express) {
  const listHandler = async (req: any, res: any) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const posts = await listLegacyPostsForActor(userId);
      res.json({ success: true, posts });
    } catch (error) {
      sendError(res, error);
    }
  };

  app.get("/api/posts", listHandler);
  app.get("/api/posts-session", listHandler);

  app.get("/api/posts/team/:teamId", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const posts = await listLegacyPostsForTeam(userId, req.params.teamId);
      res.json({ success: true, posts });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get("/api/posts/club/:clubId", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    try {
      const posts = await listLegacyPostsForClub(userId, req.params.clubId);
      res.json({ success: true, posts });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post("/api/posts", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const parsed = legacyCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || "Invalid post" });
    }
    try {
      const mapped = mapLegacyPostCreate(parsed.data);
      const result = await sendClubMessage({ actorUserId: userId, ...mapped });
      const posts = await listLegacyPostsForActor(userId);
      const created = posts.find((post) => post.id === result.id) || posts[0];
      res.json({ success: true, post: created, message: result });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put("/api/posts/:id", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    return res.status(409).json({ success: false, error: ONE_WAY_ERROR });
  });

  app.delete("/api/posts/:id", async (req: any, res) => {
    const userId = actorId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    return res.status(409).json({ success: false, error: ONE_WAY_ERROR });
  });
}
