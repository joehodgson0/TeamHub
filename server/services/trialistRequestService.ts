import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, lte, or } from "drizzle-orm";
import { db } from "../db";
import { getEmailProvider } from "../email";
import { playerRegistrations, players, playerGuardians, teams, trialistRequests, users } from "@shared/schema";
import { dependentDateKey, normalizeDependentName } from "./dependentIdentity";
import { markAcceptedTrialist } from "./registrationService";
import { splitPlayerName } from "@shared/player-name";

const TRIALIST_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export class TrialistRequestError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "TrialistRequestError";
  }
}

function getApplicationUrl(preferredUrl?: string) {
  if (preferredUrl) return preferredUrl.replace(/\/$/, "");
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.REPLIT_DEV_DOMAIN) return `https://${process.env.REPLIT_DEV_DOMAIN}`;
  if (process.env.NODE_ENV === "production") return "https://team-hub-uk.replit.app";
  return "http://localhost:5000";
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
})[character] || character);

export async function getEligibleTrialistTeams(userId: string) {
  return db.selectDistinct({
    id: teams.id,
    name: teams.name,
    ageGroup: teams.ageGroup,
  })
    .from(players)
    .leftJoin(playerGuardians, eq(playerGuardians.playerId, players.id))
    .innerJoin(teams, eq(teams.id, players.teamId))
    .where(or(eq(players.parentId, userId), eq(playerGuardians.userId, userId)))
    .orderBy(teams.name);
}

export async function getMyTrialistRequests(userId: string) {
  await db.update(trialistRequests).set({ status: "expired", tokenHash: null }).where(and(
    eq(trialistRequests.requestedBy, userId),
    eq(trialistRequests.status, "invited"),
    lte(trialistRequests.invitationExpiresAt, new Date()),
  ));
  return db.select({
    id: trialistRequests.id,
    teamId: trialistRequests.teamId,
    teamName: teams.name,
    ageGroup: teams.ageGroup,
    email: trialistRequests.email,
    status: trialistRequests.status,
    invitationExpiresAt: trialistRequests.invitationExpiresAt,
    createdAt: trialistRequests.createdAt,
  })
    .from(trialistRequests)
    .innerJoin(teams, eq(teams.id, trialistRequests.teamId))
    .where(eq(trialistRequests.requestedBy, userId))
    .orderBy(desc(trialistRequests.createdAt));
}

export async function getTeamTrialistRequests(teamId: string) {
  return db.select({
    id: trialistRequests.id,
    email: trialistRequests.email,
    createdAt: trialistRequests.createdAt,
  })
    .from(trialistRequests)
    .where(and(
      eq(trialistRequests.teamId, teamId),
      eq(trialistRequests.status, "pending_review"),
    ))
    .orderBy(desc(trialistRequests.createdAt));
}

export async function getTrialistRequestById(requestId: string) {
  const [request] = await db.select().from(trialistRequests)
    .where(eq(trialistRequests.id, requestId))
    .limit(1);
  return request || null;
}

export async function createTrialistRequest(params: {
  teamId: string;
  userId: string;
  email: string;
}) {
  const email = params.email.trim().toLowerCase();
  const [user] = await db.select({ id: users.id, email: users.email })
    .from(users).where(eq(users.id, params.userId)).limit(1);
  const [team] = await db.select({ id: teams.id })
    .from(teams).where(eq(teams.id, params.teamId)).limit(1);
  if (!user || !team) throw new TrialistRequestError("Team or account not found", 404);
  if (!user.email || user.email.trim().toLowerCase() === email) {
    throw new TrialistRequestError("Enter another family's email address");
  }

  const [linkedPlayer] = await db.select({ id: players.id })
    .from(players)
    .leftJoin(playerGuardians, eq(playerGuardians.playerId, players.id))
    .where(and(
      eq(players.teamId, params.teamId),
      or(eq(players.parentId, params.userId), eq(playerGuardians.userId, params.userId)),
    ))
    .limit(1);
  if (!linkedPlayer) {
    throw new TrialistRequestError("You can only invite a family to a team where you are already a parent or guardian", 403);
  }

  await db.update(trialistRequests).set({ status: "expired", tokenHash: null }).where(and(
    eq(trialistRequests.teamId, params.teamId),
    eq(trialistRequests.email, email),
    eq(trialistRequests.status, "invited"),
    lte(trialistRequests.invitationExpiresAt, new Date()),
  ));

  const [duplicate] = await db.select({ id: trialistRequests.id })
    .from(trialistRequests)
    .where(and(
      eq(trialistRequests.teamId, params.teamId),
      eq(trialistRequests.email, email),
      or(
        eq(trialistRequests.status, "pending_review"),
        eq(trialistRequests.status, "invited"),
      ),
    ))
    .limit(1);
  if (duplicate) {
    throw new TrialistRequestError("There is already a request or invitation for this email and team", 409);
  }

  try {
    const [request] = await db.insert(trialistRequests).values({
      id: randomUUID(),
      teamId: params.teamId,
      email,
      requestedBy: params.userId,
    }).returning({
      id: trialistRequests.id,
      email: trialistRequests.email,
      status: trialistRequests.status,
      createdAt: trialistRequests.createdAt,
    });
    return request;
  } catch (error: any) {
    if (error?.code === "23505") {
      throw new TrialistRequestError("There is already a request or invitation for this email and team", 409);
    }
    throw error;
  }
}

export async function reviewTrialistRequest(params: {
  requestId: string;
  userId: string;
  decision: "approve" | "reject";
  appUrl?: string;
}) {
  const [request] = await db.select().from(trialistRequests)
    .where(eq(trialistRequests.id, params.requestId))
    .limit(1);
  if (!request) throw new TrialistRequestError("Trialist request not found", 404);

  const [reviewer] = await db.select({
    id: users.id,
    firstName: users.firstName,
    lastName: users.lastName,
    email: users.email,
  }).from(users).where(eq(users.id, params.userId)).limit(1);
  const [team] = await db.select({ id: teams.id, name: teams.name })
    .from(teams).where(eq(teams.id, request.teamId)).limit(1);
  if (!reviewer || !team) throw new TrialistRequestError("Team or account not found", 404);

  if (params.decision === "reject") {
    const [updated] = await db.update(trialistRequests)
      .set({ status: "rejected", reviewedBy: params.userId, reviewedAt: new Date() })
      .where(and(
        eq(trialistRequests.id, request.id),
        eq(trialistRequests.status, "pending_review"),
      ))
      .returning({ id: trialistRequests.id });
    if (!updated) throw new TrialistRequestError("This request has already been reviewed", 409);
    return { status: "rejected" as const };
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + TRIALIST_INVITATION_TTL_MS);
  const reviewedAt = new Date();
  const [claimed] = await db.update(trialistRequests)
    .set({
      status: "invited",
      tokenHash,
      invitationExpiresAt: expiresAt,
      reviewedBy: params.userId,
      reviewedAt,
    })
    .where(and(
      eq(trialistRequests.id, request.id),
      eq(trialistRequests.status, "pending_review"),
    ))
    .returning({ id: trialistRequests.id });
  if (!claimed) throw new TrialistRequestError("This request has already been reviewed", 409);

  try {
    const inviterName = [reviewer.firstName, reviewer.lastName].filter(Boolean).join(" ") || reviewer.email || "A team coach";
    const webUrl = `${getApplicationUrl(params.appUrl)}/team-invite?token=${encodeURIComponent(token)}`;
    const appUrl = `teamhub://team-invite?token=${encodeURIComponent(token)}`;
    const safeTeamName = team.name.replace(/[\r\n]+/g, " ").trim();
    const text = `${inviterName} approved your family's request to trial with ${safeTeamName} on TeamHub. Sign in or create an account using ${request.email}, then add your child's details to accept.\n\nAccept invitation: ${webUrl}\nOpen in the TeamHub app: ${appUrl}\n\nThis single-use link expires in 7 days.`;
    const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto">
      <h1 style="color:#2563eb">Trial with ${escapeHtml(safeTeamName)}</h1>
      <p>${escapeHtml(inviterName)} approved your family's request. Sign in or create an account using ${escapeHtml(request.email)}, then add your child's details to accept.</p>
      <p style="margin:28px 0"><a href="${webUrl}" style="background:#2563eb;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">Accept trial invitation</a></p>
      <p><a href="${appUrl}" style="color:#2563eb">Open in the TeamHub app</a></p>
      <p>This single-use link expires in 7 days.</p>
    </div>`;
    const result = await getEmailProvider().sendEmail({
      to: request.email,
      subject: `A trial invitation for ${safeTeamName}`,
      text,
      html,
    });
    if (!result.success) throw new Error("Invitation email could not be sent");
    return { status: "invited" as const, expiresAt };
  } catch (error) {
    await db.update(trialistRequests)
      .set({
        status: "pending_review",
        tokenHash: null,
        invitationExpiresAt: null,
        reviewedBy: null,
        reviewedAt: null,
      })
      .where(and(
        eq(trialistRequests.id, request.id),
        eq(trialistRequests.status, "invited"),
      ));
    throw error;
  }
}

export async function getTrialistInvitation(token: string) {
  const tokenHash = hashToken(token);
  let request: typeof trialistRequests.$inferSelect | undefined;
  try {
    [request] = await db.select().from(trialistRequests).where(and(
      eq(trialistRequests.tokenHash, tokenHash),
      eq(trialistRequests.status, "invited"),
      gt(trialistRequests.invitationExpiresAt, new Date()),
    )).limit(1);
  } catch (error: any) {
    if (error?.code === "42P01") return null;
    throw error;
  }
  if (!request) return null;
  const [team] = await db.select().from(teams).where(eq(teams.id, request.teamId)).limit(1);
  if (!team) return null;
  return {
    invitation: {
      email: request.email,
      role: "parent" as const,
      expiresAt: request.invitationExpiresAt,
      isTrialist: true,
    },
    team,
  };
}

export async function acceptTrialistInvitation(params: {
  token: string;
  userId: string;
  dependentName: string;
  dependentDateOfBirth: Date;
}) {
  const tokenHash = hashToken(params.token);
  return db.transaction(async (tx: any) => {
    const [request] = await tx.select().from(trialistRequests).where(and(
      eq(trialistRequests.tokenHash, tokenHash),
      eq(trialistRequests.status, "invited"),
      gt(trialistRequests.invitationExpiresAt, new Date()),
    )).limit(1);
    if (!request) throw new TrialistRequestError("This trial invitation is invalid, expired, or already used", 404);

    const [user] = await tx.select().from(users).where(eq(users.id, params.userId)).limit(1);
    const [team] = await tx.select().from(teams).where(eq(teams.id, request.teamId)).limit(1);
    if (!user || !team) throw new TrialistRequestError("The invited team or account no longer exists", 404);
    if (!user.email || user.email.trim().toLowerCase() !== request.email) {
      throw new TrialistRequestError("Sign in with the invited email address to accept this invitation", 403);
    }
    if (user.clubId && user.clubId !== team.clubId) {
      throw new TrialistRequestError("This account already belongs to a different club", 403);
    }
    if (!params.dependentName.trim()) throw new TrialistRequestError("Enter the child's name");

    const teamPlayers = await tx.select().from(players).where(eq(players.teamId, team.id));
    const normalizedName = normalizeDependentName(params.dependentName);
    const dateKey = dependentDateKey(params.dependentDateOfBirth);
    const duplicate = teamPlayers.find((player: any) =>
      normalizeDependentName(player.name) === normalizedName && dependentDateKey(player.dateOfBirth) === dateKey,
    );
    if (duplicate) {
      throw new TrialistRequestError("A matching player already exists on this team. Please ask the coach to review the existing player profile.", 409);
    }

    const [claimed] = await tx.update(trialistRequests)
      .set({ status: "accepted", acceptedAt: new Date() })
      .where(and(
        eq(trialistRequests.id, request.id),
        eq(trialistRequests.status, "invited"),
      ))
      .returning({ id: trialistRequests.id });
    if (!claimed) throw new TrialistRequestError("This trial invitation has already been used", 409);

    const roles = [...new Set([...(user.roles || []), "parent"])];
    await tx.update(users).set({ roles, clubId: team.clubId, updatedAt: new Date() }).where(eq(users.id, user.id));

    const playerId = `player_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
    const named = splitPlayerName(params.dependentName);
    const [player] = await tx.insert(players).values({
      id: playerId,
      name: named.name,
      dateOfBirth: params.dependentDateOfBirth,
      teamId: team.id,
      parentId: user.id,
      attendance: 0,
      totalEvents: 0,
      firstName: named.firstName,
      lastName: named.lastName,
    }).returning();
    await tx.insert(playerGuardians).values({ playerId, userId: user.id }).onConflictDoNothing();
    await tx.update(teams).set({ playerIds: [...new Set([...(team.playerIds || []), playerId])] }).where(eq(teams.id, team.id));
    await tx.update(trialistRequests).set({ acceptedPlayerId: playerId })
      .where(eq(trialistRequests.id, request.id));

    return { role: "parent" as const, team, player, linkedExistingDependent: false, isTrialist: true };
  }).then(async (result: { player: { id: string } }) => {
    await markAcceptedTrialist(result.player.id);
    return result;
  });
}

export async function getTrialistPlayerIds(teamId: string) {
  try {
    const rows = await db.select({ playerId: playerRegistrations.playerId })
      .from(playerRegistrations)
      .where(and(
        eq(playerRegistrations.teamId, teamId),
        eq(playerRegistrations.membershipStatus, "trialist"),
      ));
    return rows.map(({ playerId }: { playerId: string }) => playerId);
  } catch (error: any) {
    if (error?.code === "42P01") return [];
    throw error;
  }
}
