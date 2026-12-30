import { eq } from "drizzle-orm";
import { clubs } from "@shared/schema";
import {
  evaluateMembershipEntitlementGate,
  playerHasEntitlement,
} from "@shared/membership-payment-rules";
import { db } from "../db";
import { getChildEntitlements, MembershipPackageError } from "./membershipPackageService";
import { canManageClub } from "./clubAccess";

export async function getPlayerEntitlementKeys(actorUserId: string, playerId: string): Promise<string[]> {
  const entitlements = await getChildEntitlements({ actorUserId, playerId });
  return entitlements.keys;
}

export async function assertPlayerHasEntitlement(input: {
  actorUserId: string;
  playerId: string;
  entitlementKey: string;
}) {
  const keys = await getPlayerEntitlementKeys(input.actorUserId, input.playerId);
  if (!playerHasEntitlement(keys, input.entitlementKey)) {
    throw new MembershipPackageError("This child's membership does not include that benefit", 403);
  }
  return { keys, entitlementKey: input.entitlementKey };
}

export async function assertPlayerFeatureAccess(input: {
  actorUserId: string;
  playerId: string;
  clubId: string;
  feature: string;
}) {
  const [club] = await db.select().from(clubs).where(eq(clubs.id, input.clubId)).limit(1);
  const keys = await getPlayerEntitlementKeys(input.actorUserId, input.playerId);
  const gate = evaluateMembershipEntitlementGate({
    gates: club?.membershipEntitlementGates || {},
    feature: input.feature,
    playerKeys: keys,
  });
  if (!gate.allowed) {
    throw new MembershipPackageError("This child's membership does not include that benefit", 403);
  }
  return { ...gate, keys };
}

export async function updateClubEntitlementGates(input: {
  actorUserId: string;
  clubId: string;
  gates: Record<string, string>;
}) {
  if (!(await canManageClub(input.actorUserId, input.clubId))) {
    throw new MembershipPackageError("Only authorised club staff can configure entitlement gates", 403);
  }
  const [updated] = await db.update(clubs).set({
    membershipEntitlementGates: input.gates,
  }).where(eq(clubs.id, input.clubId)).returning();
  return updated?.membershipEntitlementGates || {};
}

export async function getClubEntitlementGates(clubId: string) {
  const [club] = await db.select().from(clubs).where(eq(clubs.id, clubId)).limit(1);
  return club?.membershipEntitlementGates || {};
}
