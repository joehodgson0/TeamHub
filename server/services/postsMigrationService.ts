import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db, pool } from "../db";
import { storage } from "../storage";
import {
  clubMessages,
  type ClubMessage,
  type ClubMessageKind,
} from "@shared/schema";

import { loadActor } from "./clubAccess";
import { listInboxMessages, listMessageFeed, listSentMessages, MessagingError } from "./messagingService";

export type LegacyPost = {
  id: string;
  type: "kit_request" | "player_request" | "announcement";
  title: string;
  content: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  teamId?: string;
  clubId?: string;
  createdAt: Date;
};

function migrationSqlPath() {
  return path.resolve(process.cwd(), "migrations/0018_merge_posts_into_messages.sql");
}

export async function migrateLegacyPostsToClubMessages(): Promise<{ copied: number }> {
  const beforeRows: ClubMessage[] = await db.select().from(clubMessages);
  const beforeCount = beforeRows.filter((row) => row.legacyPostId).length;
  const sqlText = fs.readFileSync(migrationSqlPath(), "utf8");
  await pool.query(sqlText);
  const afterRows: ClubMessage[] = await db.select().from(clubMessages);
  const afterCount = afterRows.filter((row) => row.legacyPostId).length;
  return { copied: Math.max(0, afterCount - beforeCount) };
}

function legacyTypeForKind(kind: ClubMessageKind, originalType?: string | null): LegacyPost["type"] {
  if (originalType === "kit_request" || originalType === "player_request" || originalType === "announcement") {
    return originalType;
  }
  if (kind === "kit_notice") return "kit_request";
  return "announcement";
}

async function originalPostType(legacyPostId: string | null): Promise<string | null> {
  if (!legacyPostId) return null;
  const post = await storage.getPost(legacyPostId);
  return post?.type ?? null;
}

async function toLegacyPost(message: ClubMessage): Promise<LegacyPost> {
  const sender = await storage.getUser(message.senderUserId);
  const originalType = await originalPostType(message.legacyPostId);
  const teamId = message.audienceType === "teams" ? message.audienceTeamIds[0] : undefined;
  return {
    id: message.legacyPostId || message.id,
    type: legacyTypeForKind(message.kind, originalType),
    title: message.title,
    content: message.body,
    authorId: message.senderUserId,
    authorName: sender ? `${sender.firstName || ""} ${sender.lastName || ""}`.trim() || sender.email || "Club staff" : "Club staff",
    authorRole: message.senderRole,
    teamId,
    clubId: message.clubId,
    createdAt: message.createdAt,
  };
}

export async function listLegacyPostsForActor(actorUserId: string): Promise<LegacyPost[]> {
  const actor = await loadActor(actorUserId);
  if (!actor) throw new MessagingError("Unauthorized", 401);

  const inbox = await listInboxMessages(actorUserId);
  const feed = await listMessageFeed(actorUserId, { scope: "all" });
  const sent = await listSentMessages(actorUserId);
  const ids = new Set<string>([
    ...inbox.map((item) => item.id),
    ...feed.map((item) => item.id),
    ...sent.map((item) => item.id),
  ]);

  const posts: LegacyPost[] = [];
  for (const id of ids) {
    const [message] = await db.select().from(clubMessages).where(eq(clubMessages.id, id)).limit(1);
    if (!message || message.status !== "sent") continue;
    if (message.audienceType !== "club" && message.audienceType !== "teams") continue;
    posts.push(await toLegacyPost(message));
  }

  return posts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export async function listLegacyPostsForTeam(actorUserId: string, teamId: string): Promise<LegacyPost[]> {
  const posts = await listLegacyPostsForActor(actorUserId);
  return posts.filter((post) => post.teamId === teamId);
}

export async function listLegacyPostsForClub(actorUserId: string, clubId: string): Promise<LegacyPost[]> {
  const actor = await loadActor(actorUserId);
  if (!actor) throw new MessagingError("Unauthorized", 401);
  const actorClubId = actor.activeClubId || actor.clubId;
  if (actorClubId !== clubId) throw new MessagingError("You cannot view posts for that club", 403);
  const posts = await listLegacyPostsForActor(actorUserId);
  return posts.filter((post) => post.clubId === clubId && !post.teamId);
}

export function mapLegacyPostCreate(body: {
  type?: string;
  title?: string;
  content?: string;
  scope?: string;
  teamId?: string;
}): {
  kind: ClubMessageKind;
  title: string;
  body: string;
  audienceType: "club" | "teams";
  teamIds?: string[];
  sendEmail: boolean;
} {
  const title = body.title?.trim() || "";
  const content = body.content?.trim() || "";
  if (!body.type || !title || !content || !body.scope) {
    throw new MessagingError("Missing required fields", 400);
  }
  if (body.scope !== "team" && body.scope !== "club") {
    throw new MessagingError("Invalid post scope", 400);
  }
  if (body.scope === "team" && !body.teamId) {
    throw new MessagingError("Team ID is required for team posts", 400);
  }

  let kind: ClubMessageKind = body.scope === "team" ? "team_update" : "general";
  if (body.type === "kit_request") kind = "kit_notice";
  if (body.type === "player_request") kind = "team_update";

  return {
    kind,
    title,
    body: content,
    audienceType: body.scope === "team" ? "teams" : "club",
    teamIds: body.scope === "team" ? [body.teamId!] : undefined,
    sendEmail: false,
  };
}
