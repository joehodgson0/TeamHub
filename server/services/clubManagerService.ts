import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  clubManagerApplications,
  clubMemberships,
  clubs,
  users,
  type ClubRole,
} from "@shared/schema";
import { db } from "../db";

export async function createClubManagerApplication(input: {
  userId: string;
  applicantName: string;
  requestedClubName: string;
  requestedClubId: string | null;
  requestNewClub: boolean;
}) {
  const [pending] = await db
    .select()
    .from(clubManagerApplications)
    .where(and(
      eq(clubManagerApplications.userId, input.userId),
      eq(clubManagerApplications.status, "pending"),
    ));
  if (pending) return { application: pending, alreadyPending: true };

  const [application] = await db
    .insert(clubManagerApplications)
    .values({
      id: `cma_${randomUUID()}`,
      ...input,
      status: "pending",
    })
    .returning();
  return { application, alreadyPending: false };
}

export async function getMyClubManagerApplications(userId: string) {
  return db
    .select()
    .from(clubManagerApplications)
    .where(eq(clubManagerApplications.userId, userId));
}

export async function getPendingClubManagerApplications() {
  const rows = await db
    .select({
      application: clubManagerApplications,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(clubManagerApplications)
    .innerJoin(users, eq(users.id, clubManagerApplications.userId))
    .where(eq(clubManagerApplications.status, "pending"));
  return rows.map(({ application, ...account }) => ({ ...application, ...account }));
}

function createClubCode(): string {
  return randomBytes(6).toString("hex").slice(0, 8).toUpperCase();
}

export async function reviewClubManagerApplication(input: {
  applicationId: string;
  reviewerId: string;
  decision: "approve" | "reject";
  targetClubId?: string;
  decisionNote?: string;
}) {
  return db.transaction(async (tx) => {
    const [application] = await tx
      .select()
      .from(clubManagerApplications)
      .where(eq(clubManagerApplications.id, input.applicationId));
    if (!application) throw new Error("APPLICATION_NOT_FOUND");
    if (application.status !== "pending") throw new Error("APPLICATION_ALREADY_REVIEWED");

    if (input.decision === "reject") {
      const [updated] = await tx
        .update(clubManagerApplications)
        .set({
          status: "rejected",
          reviewedBy: input.reviewerId,
          reviewNote: input.decisionNote?.trim() || null,
          reviewedAt: new Date(),
        })
        .where(and(
          eq(clubManagerApplications.id, input.applicationId),
          eq(clubManagerApplications.status, "pending"),
        ))
        .returning();
      if (!updated) throw new Error("APPLICATION_ALREADY_REVIEWED");
      return { application: updated, club: null };
    }

    let clubId = input.targetClubId || application.requestedClubId || undefined;
    let createdClub: typeof clubs.$inferSelect | null = null;
    if (application.requestNewClub) {
      if (input.targetClubId) throw new Error("NEW_CLUB_CANNOT_USE_EXISTING_ID");
      const id = `club_${randomUUID()}`;
      let code = createClubCode();
      let unique = false;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const [existing] = await tx.select({ id: clubs.id }).from(clubs).where(eq(clubs.code, code));
        if (!existing) {
          unique = true;
          break;
        }
        code = createClubCode();
      }
      if (!unique) throw new Error("CLUB_CODE_GENERATION_FAILED");
      const [created] = await tx
        .insert(clubs)
        .values({ id, name: application.requestedClubName.trim(), code })
        .returning();
      createdClub = created;
      clubId = created.id;
    }
    if (!clubId) throw new Error("TARGET_CLUB_REQUIRED");

    const [targetClub] = await tx.select().from(clubs).where(eq(clubs.id, clubId));
    if (!targetClub) throw new Error("TARGET_CLUB_NOT_FOUND");

    const [membership] = await tx.select().from(clubMemberships).where(and(
      eq(clubMemberships.userId, application.userId),
      eq(clubMemberships.clubId, clubId),
    ));
    const roles = [...new Set<ClubRole>([...(membership?.roles || []), "clubManager"])];
    await tx
      .insert(clubMemberships)
      .values({
        userId: application.userId,
        clubId,
        roles,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [clubMemberships.userId, clubMemberships.clubId],
        set: { roles, updatedAt: new Date() },
      });

    const [account] = await tx.select().from(users).where(eq(users.id, application.userId));
    if (account && !account.activeClubId) {
      await tx.update(users).set({
        activeClubId: clubId,
        ...(!account.clubId ? { clubId } : {}),
        updatedAt: new Date(),
      }).where(eq(users.id, account.id));
    }

    const [updated] = await tx
      .update(clubManagerApplications)
      .set({
        status: "approved",
        requestedClubId: clubId,
        reviewedBy: input.reviewerId,
        reviewNote: input.decisionNote?.trim() || null,
        reviewedAt: new Date(),
      })
      .where(and(
        eq(clubManagerApplications.id, input.applicationId),
        eq(clubManagerApplications.status, "pending"),
      ))
      .returning();
    if (!updated) throw new Error("APPLICATION_ALREADY_REVIEWED");
    return { application: updated, club: createdClub || targetClub };
  });
}

export async function updateClubPlatformCommission(clubId: string, platformFeeBps: number) {
  const [club] = await db
    .update(clubs)
    .set({ platformFeeBps })
    .where(eq(clubs.id, clubId))
    .returning();
  return club;
}
