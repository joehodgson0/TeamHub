import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  membershipBoltOnVersions,
  membershipBoltOns,
  membershipPackageVersions,
  membershipPackages,
  membershipPaymentScheduleItems,
  membershipSubscriptionBoltOns,
  membershipSubscriptions,
  type MembershipBenefitRecord,
  type MembershipBillingFrequency,
  type MembershipBoltOn,
  type MembershipPackage,
  type MembershipPaymentScheduleItem,
  type MembershipSubscription,
} from "@shared/schema";
import {
  DEFAULT_MEMBERSHIP_LIFECYCLE,
  buildMembershipPaymentSchedule,
  collectActiveEntitlementKeys,
  isCurrentMembershipStatus,
  pendingBalancePence,
} from "@shared/membership-package-rules";
import { canManageClub, isClubStaff, loadActor } from "./clubAccess";

export class MembershipPackageError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "MembershipPackageError";
  }
}

export type MembershipPackageOffer = {
  id: string;
  clubId: string;
  programme: string | null;
  status: string;
  currentVersion: number;
  title: string;
  description: string | null;
  benefits: MembershipBenefitRecord[];
  billingFrequency: MembershipBillingFrequency;
  recurringPricePence: number;
  initialFeePence: number;
  noticePeriodDays: number;
  allowPause: boolean;
  allowCancel: boolean;
  allowChange: boolean;
};

export type MembershipBoltOnOffer = {
  id: string;
  clubId: string;
  packageId: string | null;
  status: string;
  currentVersion: number;
  title: string;
  description: string | null;
  entitlementKeys: string[];
  benefits: MembershipBenefitRecord[];
  billingFrequency: MembershipBillingFrequency;
  pricePence: number;
};

export type MembershipSubscriptionView = MembershipSubscription & {
  boltOns: Array<typeof membershipSubscriptionBoltOns.$inferSelect>;
  schedule: MembershipPaymentScheduleItem[];
  pendingBalancePence: number;
};

type PackageInput = {
  title: string;
  description?: string | null;
  programme?: string | null;
  benefits: MembershipBenefitRecord[];
  billingFrequency: MembershipBillingFrequency;
  recurringPricePence: number;
  initialFeePence?: number;
  noticePeriodDays?: number;
  allowPause?: boolean;
  allowCancel?: boolean;
  allowChange?: boolean;
};

type BoltOnInput = {
  packageId?: string | null;
  title: string;
  description?: string | null;
  entitlementKeys: string[];
  benefits?: MembershipBenefitRecord[];
  billingFrequency: MembershipBillingFrequency;
  pricePence: number;
};

function isUniqueViolation(error: unknown): boolean {
  let current: any = error;
  while (current) {
    if (current.code === "23505") return true;
    current = current.cause;
  }
  return false;
}

async function requireClubStaff(actorUserId: string, clubId: string) {
  if (!(await canManageClub(actorUserId, clubId))) {
    throw new MembershipPackageError("Only authorised club staff can manage membership packages", 403);
  }
}

async function getPlayerClub(playerId: string) {
  const player = await storage.getPlayer(playerId);
  if (!player) throw new MembershipPackageError("Player not found", 404);
  const team = await storage.getTeam(player.teamId);
  if (!team) throw new MembershipPackageError("Team not found", 404);
  return { player, team, clubId: team.clubId };
}

async function assertCanViewPlayerMembership(playerId: string, actorUserId: string) {
  const context = await getPlayerClub(playerId);
  if (await storage.isPlayerGuardian(context.player.id, actorUserId)) return context;
  const actor = await loadActor(actorUserId);
  if (isClubStaff(actor, context.clubId)) return context;
  throw new MembershipPackageError("You cannot view this child's membership", 403);
}

async function assertGuardian(playerId: string, actorUserId: string) {
  const context = await getPlayerClub(playerId);
  if (!(await storage.isPlayerGuardian(context.player.id, actorUserId))) {
    throw new MembershipPackageError("You can only manage memberships for your own children", 403);
  }
  return context;
}

async function loadPackageOffer(packageId: string): Promise<MembershipPackageOffer> {
  const [pkg] = await db.select().from(membershipPackages).where(eq(membershipPackages.id, packageId)).limit(1);
  if (!pkg) throw new MembershipPackageError("Package not found", 404);
  const [version] = await db
    .select()
    .from(membershipPackageVersions)
    .where(and(
      eq(membershipPackageVersions.packageId, pkg.id),
      eq(membershipPackageVersions.version, pkg.currentVersion),
    ))
    .limit(1);
  if (!version) throw new MembershipPackageError("Package version not found", 404);
  return flattenPackage(pkg, version);
}

function flattenPackage(
  pkg: MembershipPackage,
  version: typeof membershipPackageVersions.$inferSelect,
): MembershipPackageOffer {
  return {
    id: pkg.id,
    clubId: pkg.clubId,
    programme: pkg.programme,
    status: pkg.status,
    currentVersion: pkg.currentVersion,
    title: version.title,
    description: version.description,
    benefits: version.benefits || [],
    billingFrequency: version.billingFrequency,
    recurringPricePence: version.recurringPricePence,
    initialFeePence: version.initialFeePence,
    noticePeriodDays: version.noticePeriodDays,
    allowPause: version.allowPause,
    allowCancel: version.allowCancel,
    allowChange: version.allowChange,
  };
}

async function loadBoltOnOffer(boltOnId: string): Promise<MembershipBoltOnOffer> {
  const [boltOn] = await db.select().from(membershipBoltOns).where(eq(membershipBoltOns.id, boltOnId)).limit(1);
  if (!boltOn) throw new MembershipPackageError("Bolt-on not found", 404);
  const [version] = await db
    .select()
    .from(membershipBoltOnVersions)
    .where(and(
      eq(membershipBoltOnVersions.boltOnId, boltOn.id),
      eq(membershipBoltOnVersions.version, boltOn.currentVersion),
    ))
    .limit(1);
  if (!version) throw new MembershipPackageError("Bolt-on version not found", 404);
  return flattenBoltOn(boltOn, version);
}

function flattenBoltOn(
  boltOn: MembershipBoltOn,
  version: typeof membershipBoltOnVersions.$inferSelect,
): MembershipBoltOnOffer {
  return {
    id: boltOn.id,
    clubId: boltOn.clubId,
    packageId: boltOn.packageId,
    status: boltOn.status,
    currentVersion: boltOn.currentVersion,
    title: version.title,
    description: version.description,
    entitlementKeys: version.entitlementKeys || [],
    benefits: version.benefits || [],
    billingFrequency: version.billingFrequency,
    pricePence: version.pricePence,
  };
}

async function loadSubscriptionView(subscriptionId: string): Promise<MembershipSubscriptionView> {
  const [subscription] = await db
    .select()
    .from(membershipSubscriptions)
    .where(eq(membershipSubscriptions.id, subscriptionId))
    .limit(1);
  if (!subscription) throw new MembershipPackageError("Subscription not found", 404);
  const boltOns = await db
    .select()
    .from(membershipSubscriptionBoltOns)
    .where(eq(membershipSubscriptionBoltOns.subscriptionId, subscription.id));
  const schedule = await db
    .select()
    .from(membershipPaymentScheduleItems)
    .where(eq(membershipPaymentScheduleItems.subscriptionId, subscription.id))
    .orderBy(membershipPaymentScheduleItems.dueDate);
  return {
    ...subscription,
    boltOns,
    schedule,
    pendingBalancePence: pendingBalancePence(schedule),
  };
}

async function currentSubscriptionForPlayer(playerId: string) {
  const rows = await db
    .select()
    .from(membershipSubscriptions)
    .where(eq(membershipSubscriptions.playerId, playerId))
    .orderBy(desc(membershipSubscriptions.createdAt));
  return rows.find((row) => isCurrentMembershipStatus(row.status)) || null;
}

function normalizeBenefits(benefits: MembershipBenefitRecord[] | undefined): MembershipBenefitRecord[] {
  return (benefits || []).map((benefit) => ({
    key: benefit.key.trim(),
    label: benefit.label.trim(),
  }));
}

export async function listClubMembershipPackages(actorUserId: string, clubId: string) {
  const actor = await loadActor(actorUserId);
  const staff = isClubStaff(actor, clubId);
  if (!staff) {
    const children = actor?.roles?.includes("parent") ? await storage.getPlayersByParentId(actorUserId) : [];
    let allowed = false;
    for (const child of children) {
      const team = await storage.getTeam(child.teamId);
      if (team?.clubId === clubId) allowed = true;
    }
    if (!allowed) throw new MembershipPackageError("You cannot view this club's packages", 403);
  }

  const packages = await db.select().from(membershipPackages).where(eq(membershipPackages.clubId, clubId));
  const visible = staff ? packages : packages.filter((pkg) => pkg.status === "published");
  const offers: MembershipPackageOffer[] = [];
  for (const pkg of visible) {
    offers.push(await loadPackageOffer(pkg.id));
  }
  return offers.sort((left, right) => left.title.localeCompare(right.title));
}

export async function createMembershipPackage(params: PackageInput & { actorUserId: string; clubId: string }) {
  await requireClubStaff(params.actorUserId, params.clubId);
  const packageId = `mpkg_${randomUUID()}`;
  const versionId = `mpver_${randomUUID()}`;
  await db.transaction(async (tx) => {
    await tx.insert(membershipPackages).values({
      id: packageId,
      clubId: params.clubId,
      programme: params.programme?.trim() || null,
      status: "draft",
      currentVersion: 1,
      createdBy: params.actorUserId,
    });
    await tx.insert(membershipPackageVersions).values({
      id: versionId,
      packageId,
      version: 1,
      title: params.title.trim(),
      description: params.description?.trim() || null,
      benefits: normalizeBenefits(params.benefits),
      billingFrequency: params.billingFrequency,
      recurringPricePence: params.recurringPricePence,
      initialFeePence: params.initialFeePence ?? 0,
      noticePeriodDays: params.noticePeriodDays ?? DEFAULT_MEMBERSHIP_LIFECYCLE.noticePeriodDays,
      allowPause: params.allowPause ?? DEFAULT_MEMBERSHIP_LIFECYCLE.allowPause,
      allowCancel: params.allowCancel ?? DEFAULT_MEMBERSHIP_LIFECYCLE.allowCancel,
      allowChange: params.allowChange ?? DEFAULT_MEMBERSHIP_LIFECYCLE.allowChange,
      createdBy: params.actorUserId,
    });
  });
  return loadPackageOffer(packageId);
}

export async function updateMembershipPackage(params: PackageInput & { actorUserId: string; packageId: string }) {
  const [pkg] = await db.select().from(membershipPackages).where(eq(membershipPackages.id, params.packageId)).limit(1);
  if (!pkg) throw new MembershipPackageError("Package not found", 404);
  await requireClubStaff(params.actorUserId, pkg.clubId);
  if (pkg.status === "archived") {
    throw new MembershipPackageError("Archived packages cannot be edited", 400);
  }
  const nextVersion = pkg.currentVersion + 1;
  await db.transaction(async (tx) => {
    await tx.insert(membershipPackageVersions).values({
      id: `mpver_${randomUUID()}`,
      packageId: pkg.id,
      version: nextVersion,
      title: params.title.trim(),
      description: params.description?.trim() || null,
      benefits: normalizeBenefits(params.benefits),
      billingFrequency: params.billingFrequency,
      recurringPricePence: params.recurringPricePence,
      initialFeePence: params.initialFeePence ?? 0,
      noticePeriodDays: params.noticePeriodDays ?? DEFAULT_MEMBERSHIP_LIFECYCLE.noticePeriodDays,
      allowPause: params.allowPause ?? DEFAULT_MEMBERSHIP_LIFECYCLE.allowPause,
      allowCancel: params.allowCancel ?? DEFAULT_MEMBERSHIP_LIFECYCLE.allowCancel,
      allowChange: params.allowChange ?? DEFAULT_MEMBERSHIP_LIFECYCLE.allowChange,
      createdBy: params.actorUserId,
    });
    await tx.update(membershipPackages).set({
      programme: params.programme?.trim() || null,
      currentVersion: nextVersion,
      updatedAt: new Date(),
    }).where(eq(membershipPackages.id, pkg.id));
  });
  return loadPackageOffer(pkg.id);
}

export async function publishMembershipPackage(params: { actorUserId: string; packageId: string }) {
  const [pkg] = await db.select().from(membershipPackages).where(eq(membershipPackages.id, params.packageId)).limit(1);
  if (!pkg) throw new MembershipPackageError("Package not found", 404);
  await requireClubStaff(params.actorUserId, pkg.clubId);
  await db.update(membershipPackages).set({
    status: "published",
    updatedAt: new Date(),
  }).where(eq(membershipPackages.id, pkg.id));
  return loadPackageOffer(pkg.id);
}

export async function archiveMembershipPackage(params: { actorUserId: string; packageId: string }) {
  const [pkg] = await db.select().from(membershipPackages).where(eq(membershipPackages.id, params.packageId)).limit(1);
  if (!pkg) throw new MembershipPackageError("Package not found", 404);
  await requireClubStaff(params.actorUserId, pkg.clubId);
  await db.update(membershipPackages).set({
    status: "archived",
    updatedAt: new Date(),
  }).where(eq(membershipPackages.id, pkg.id));
  return loadPackageOffer(pkg.id);
}

export async function listClubMembershipBoltOns(actorUserId: string, clubId: string) {
  const actor = await loadActor(actorUserId);
  const staff = isClubStaff(actor, clubId);
  if (!staff) {
    const children = actor?.roles?.includes("parent") ? await storage.getPlayersByParentId(actorUserId) : [];
    let allowed = false;
    for (const child of children) {
      const team = await storage.getTeam(child.teamId);
      if (team?.clubId === clubId) allowed = true;
    }
    if (!allowed) throw new MembershipPackageError("You cannot view this club's bolt-ons", 403);
  }
  const boltOns = await db.select().from(membershipBoltOns).where(eq(membershipBoltOns.clubId, clubId));
  const visible = staff ? boltOns : boltOns.filter((boltOn) => boltOn.status === "published");
  const offers: MembershipBoltOnOffer[] = [];
  for (const boltOn of visible) {
    offers.push(await loadBoltOnOffer(boltOn.id));
  }
  return offers.sort((left, right) => left.title.localeCompare(right.title));
}

export async function createMembershipBoltOn(params: BoltOnInput & { actorUserId: string; clubId: string }) {
  await requireClubStaff(params.actorUserId, params.clubId);
  if (params.packageId) {
    const [pkg] = await db.select().from(membershipPackages).where(eq(membershipPackages.id, params.packageId)).limit(1);
    if (!pkg || pkg.clubId !== params.clubId) {
      throw new MembershipPackageError("Bolt-on package must belong to the same club", 400);
    }
  }
  const boltOnId = `mbolt_${randomUUID()}`;
  await db.transaction(async (tx) => {
    await tx.insert(membershipBoltOns).values({
      id: boltOnId,
      clubId: params.clubId,
      packageId: params.packageId || null,
      status: "draft",
      currentVersion: 1,
      createdBy: params.actorUserId,
    });
    await tx.insert(membershipBoltOnVersions).values({
      id: `mbver_${randomUUID()}`,
      boltOnId,
      version: 1,
      title: params.title.trim(),
      description: params.description?.trim() || null,
      entitlementKeys: [...new Set(params.entitlementKeys.map((key) => key.trim()).filter(Boolean))],
      benefits: normalizeBenefits(params.benefits?.length ? params.benefits : params.entitlementKeys.map((key) => ({ key, label: key }))),
      billingFrequency: params.billingFrequency,
      pricePence: params.pricePence,
      createdBy: params.actorUserId,
    });
  });
  return loadBoltOnOffer(boltOnId);
}

export async function updateMembershipBoltOn(params: BoltOnInput & { actorUserId: string; boltOnId: string }) {
  const [boltOn] = await db.select().from(membershipBoltOns).where(eq(membershipBoltOns.id, params.boltOnId)).limit(1);
  if (!boltOn) throw new MembershipPackageError("Bolt-on not found", 404);
  await requireClubStaff(params.actorUserId, boltOn.clubId);
  if (boltOn.status === "archived") {
    throw new MembershipPackageError("Archived bolt-ons cannot be edited", 400);
  }
  if (params.packageId) {
    const [pkg] = await db.select().from(membershipPackages).where(eq(membershipPackages.id, params.packageId)).limit(1);
    if (!pkg || pkg.clubId !== boltOn.clubId) {
      throw new MembershipPackageError("Bolt-on package must belong to the same club", 400);
    }
  }
  const nextVersion = boltOn.currentVersion + 1;
  await db.transaction(async (tx) => {
    await tx.insert(membershipBoltOnVersions).values({
      id: `mbver_${randomUUID()}`,
      boltOnId: boltOn.id,
      version: nextVersion,
      title: params.title.trim(),
      description: params.description?.trim() || null,
      entitlementKeys: [...new Set(params.entitlementKeys.map((key) => key.trim()).filter(Boolean))],
      benefits: normalizeBenefits(params.benefits?.length ? params.benefits : params.entitlementKeys.map((key) => ({ key, label: key }))),
      billingFrequency: params.billingFrequency,
      pricePence: params.pricePence,
      createdBy: params.actorUserId,
    });
    await tx.update(membershipBoltOns).set({
      packageId: params.packageId === undefined ? boltOn.packageId : params.packageId,
      currentVersion: nextVersion,
      updatedAt: new Date(),
    }).where(eq(membershipBoltOns.id, boltOn.id));
  });
  return loadBoltOnOffer(boltOn.id);
}

export async function publishMembershipBoltOn(params: { actorUserId: string; boltOnId: string }) {
  const [boltOn] = await db.select().from(membershipBoltOns).where(eq(membershipBoltOns.id, params.boltOnId)).limit(1);
  if (!boltOn) throw new MembershipPackageError("Bolt-on not found", 404);
  await requireClubStaff(params.actorUserId, boltOn.clubId);
  await db.update(membershipBoltOns).set({ status: "published", updatedAt: new Date() }).where(eq(membershipBoltOns.id, boltOn.id));
  return loadBoltOnOffer(boltOn.id);
}

export async function archiveMembershipBoltOn(params: { actorUserId: string; boltOnId: string }) {
  const [boltOn] = await db.select().from(membershipBoltOns).where(eq(membershipBoltOns.id, params.boltOnId)).limit(1);
  if (!boltOn) throw new MembershipPackageError("Bolt-on not found", 404);
  await requireClubStaff(params.actorUserId, boltOn.clubId);
  await db.update(membershipBoltOns).set({ status: "archived", updatedAt: new Date() }).where(eq(membershipBoltOns.id, boltOn.id));
  return loadBoltOnOffer(boltOn.id);
}

export async function listPublishedOffersForPlayer(params: {
  actorUserId: string;
  playerId: string;
  programme?: string | null;
}) {
  const { clubId } = await assertCanViewPlayerMembership(params.playerId, params.actorUserId);
  const packages = (await listClubMembershipPackages(params.actorUserId, clubId))
    .filter((pkg) => pkg.status === "published")
    .filter((pkg) => !params.programme || !pkg.programme || pkg.programme === params.programme);
  const boltOns = (await listClubMembershipBoltOns(params.actorUserId, clubId))
    .filter((boltOn) => boltOn.status === "published");
  return { clubId, packages, boltOns };
}

async function resolvePublishedSelection(clubId: string, packageId: string, boltOnIds: string[]) {
  const pkg = await loadPackageOffer(packageId);
  if (pkg.clubId !== clubId) throw new MembershipPackageError("Package is not available for this child's club", 403);
  if (pkg.status !== "published") throw new MembershipPackageError("Package is not published", 400);

  const uniqueBoltOnIds = [...new Set(boltOnIds)];
  const boltOns: MembershipBoltOnOffer[] = [];
  for (const boltOnId of uniqueBoltOnIds) {
    const boltOn = await loadBoltOnOffer(boltOnId);
    if (boltOn.clubId !== clubId) throw new MembershipPackageError("Bolt-on is not available for this child's club", 403);
    if (boltOn.status !== "published") throw new MembershipPackageError("Bolt-on is not published", 400);
    if (boltOn.packageId && boltOn.packageId !== pkg.id) {
      throw new MembershipPackageError("Bolt-on is not available for the selected package", 400);
    }
    boltOns.push(boltOn);
  }
  return { pkg, boltOns };
}

export async function previewMembershipSelection(params: {
  actorUserId: string;
  playerId: string;
  packageId: string;
  boltOnIds: string[];
}) {
  const { clubId } = await assertGuardian(params.playerId, params.actorUserId);
  const { pkg, boltOns } = await resolvePublishedSelection(clubId, params.packageId, params.boltOnIds);
  const startDate = new Date();
  const schedule = buildMembershipPaymentSchedule({
    billingFrequency: pkg.billingFrequency,
    recurringPricePence: pkg.recurringPricePence,
    initialFeePence: pkg.initialFeePence,
    boltOns: boltOns.map((boltOn) => ({
      title: boltOn.title,
      pricePence: boltOn.pricePence,
      billingFrequency: boltOn.billingFrequency,
    })),
    startDate,
  });
  return {
    package: pkg,
    boltOns,
    initialPaymentPence: pkg.initialFeePence,
    recurringPricePence: pkg.recurringPricePence,
    billingFrequency: pkg.billingFrequency,
    schedule: schedule.map((item) => ({
      ...item,
      dueDate: item.dueDate.toISOString(),
      status: "pending" as const,
    })),
    pendingBalancePence: schedule.reduce((sum, item) => sum + item.amountPence, 0),
  };
}

async function createSubscriptionFromSelection(params: {
  actorUserId: string;
  playerId: string;
  clubId: string;
  packageId: string;
  boltOnIds: string[];
}) {
  const { pkg, boltOns } = await resolvePublishedSelection(params.clubId, params.packageId, params.boltOnIds);
  const [version] = await db
    .select()
    .from(membershipPackageVersions)
    .where(and(
      eq(membershipPackageVersions.packageId, pkg.id),
      eq(membershipPackageVersions.version, pkg.currentVersion),
    ))
    .limit(1);
  if (!version) throw new MembershipPackageError("Package version not found", 404);

  const subscriptionId = `msub_${randomUUID()}`;
  const startDate = new Date();
  const schedule = buildMembershipPaymentSchedule({
    billingFrequency: pkg.billingFrequency,
    recurringPricePence: pkg.recurringPricePence,
    initialFeePence: pkg.initialFeePence,
    boltOns: boltOns.map((boltOn) => ({
      title: boltOn.title,
      pricePence: boltOn.pricePence,
      billingFrequency: boltOn.billingFrequency,
    })),
    startDate,
  });

  try {
    await db.transaction(async (tx) => {
      await tx.insert(membershipSubscriptions).values({
        id: subscriptionId,
        clubId: params.clubId,
        playerId: params.playerId,
        parentUserId: params.actorUserId,
        packageId: pkg.id,
        packageVersionId: version.id,
        packageVersion: version.version,
        purchasedTitle: pkg.title,
        purchasedDescription: pkg.description,
        purchasedProgramme: pkg.programme,
        purchasedBenefits: pkg.benefits,
        purchasedBillingFrequency: pkg.billingFrequency,
        purchasedRecurringPricePence: pkg.recurringPricePence,
        purchasedInitialFeePence: pkg.initialFeePence,
        purchasedNoticePeriodDays: pkg.noticePeriodDays,
        purchasedAllowPause: pkg.allowPause,
        purchasedAllowCancel: pkg.allowCancel,
        purchasedAllowChange: pkg.allowChange,
        status: "active",
        startedAt: startDate,
      });

      for (const boltOn of boltOns) {
        const [boltOnVersion] = await tx
          .select()
          .from(membershipBoltOnVersions)
          .where(and(
            eq(membershipBoltOnVersions.boltOnId, boltOn.id),
            eq(membershipBoltOnVersions.version, boltOn.currentVersion),
          ))
          .limit(1);
        if (!boltOnVersion) throw new MembershipPackageError("Bolt-on version not found", 404);
        await tx.insert(membershipSubscriptionBoltOns).values({
          id: `msbo_${randomUUID()}`,
          subscriptionId,
          boltOnId: boltOn.id,
          boltOnVersionId: boltOnVersion.id,
          purchasedTitle: boltOn.title,
          purchasedEntitlementKeys: boltOn.entitlementKeys,
          purchasedBenefits: boltOn.benefits,
          purchasedPricePence: boltOn.pricePence,
          purchasedBillingFrequency: boltOn.billingFrequency,
          status: "active",
        });
      }

      if (schedule.length > 0) {
        await tx.insert(membershipPaymentScheduleItems).values(
          schedule.map((item) => ({
            id: `msch_${randomUUID()}`,
            subscriptionId,
            clubId: params.clubId,
            playerId: params.playerId,
            kind: item.kind,
            description: item.description,
            amountPence: item.amountPence,
            dueDate: item.dueDate,
            status: "pending" as const,
          })),
        );
      }
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new MembershipPackageError("This child already has a current membership", 409);
    }
    throw error;
  }

  return loadSubscriptionView(subscriptionId);
}

export async function selectMembershipPackage(params: {
  actorUserId: string;
  playerId: string;
  packageId: string;
  boltOnIds: string[];
}) {
  const { clubId } = await assertGuardian(params.playerId, params.actorUserId);
  const existing = await currentSubscriptionForPlayer(params.playerId);
  if (existing) {
    throw new MembershipPackageError("This child already has a current membership. Change the package instead.", 409);
  }
  return createSubscriptionFromSelection({ ...params, clubId });
}

export async function getParentMembershipDashboard(actorUserId: string) {
  const actor = await loadActor(actorUserId);
  if (!actor?.roles?.includes("parent") && !(actor?.clubMemberships || []).some((membership) => membership.roles.includes("parent"))) {
    const children = await storage.getPlayersByParentId(actorUserId);
    if (children.length === 0) {
      throw new MembershipPackageError("Only parents can view the membership dashboard", 403);
    }
  }
  const children = await storage.getPlayersByParentId(actorUserId);
  const result = [];
  for (const child of children) {
    const team = await storage.getTeam(child.teamId);
    const current = await currentSubscriptionForPlayer(child.id);
    const historyRows = await db
      .select()
      .from(membershipSubscriptions)
      .where(eq(membershipSubscriptions.playerId, child.id))
      .orderBy(desc(membershipSubscriptions.createdAt));
    const history = [];
    for (const row of historyRows.filter((item) => item.status === "cancelled")) {
      history.push(await loadSubscriptionView(row.id));
    }
    result.push({
      playerId: child.id,
      playerName: child.name,
      clubId: team?.clubId || null,
      teamId: child.teamId,
      subscription: current ? await loadSubscriptionView(current.id) : null,
      entitlements: current
        ? collectActiveEntitlementKeys({
            subscriptionStatus: current.status,
            packageBenefitKeys: (current.purchasedBenefits || []).map((benefit) => benefit.key),
            purchasedBoltOns: (await db
              .select()
              .from(membershipSubscriptionBoltOns)
              .where(eq(membershipSubscriptionBoltOns.subscriptionId, current.id)))
              .map((boltOn) => ({
                status: boltOn.status,
                entitlementKeys: boltOn.purchasedEntitlementKeys || [],
              })),
          })
        : [],
      activeBenefits: current
        ? [
            ...(current.purchasedBenefits || []),
            ...((await db
              .select()
              .from(membershipSubscriptionBoltOns)
              .where(eq(membershipSubscriptionBoltOns.subscriptionId, current.id)))
              .filter((boltOn: { status: string }) => boltOn.status === "active")
              .flatMap((boltOn: { purchasedTitle: string; purchasedBenefits: MembershipBenefitRecord[] | null; purchasedEntitlementKeys: string[] | null }) => (
                boltOn.purchasedBenefits?.length
                  ? boltOn.purchasedBenefits
                  : (boltOn.purchasedEntitlementKeys || []).map((key) => ({ key, label: boltOn.purchasedTitle }))
              ))),
          ]
        : [],
      history,
    });
  }
  return { children: result };
}

export async function getChildEntitlements(params: { actorUserId: string; playerId: string }) {
  await assertCanViewPlayerMembership(params.playerId, params.actorUserId);
  const current = await currentSubscriptionForPlayer(params.playerId);
  if (!current) {
    return { playerId: params.playerId, subscriptionId: null, status: null, keys: [] as string[] };
  }
  const boltOns = await db
    .select()
    .from(membershipSubscriptionBoltOns)
    .where(eq(membershipSubscriptionBoltOns.subscriptionId, current.id));
  return {
    playerId: params.playerId,
    subscriptionId: current.id,
    status: current.status,
    keys: collectActiveEntitlementKeys({
      subscriptionStatus: current.status,
      packageBenefitKeys: (current.purchasedBenefits || []).map((benefit) => benefit.key),
      purchasedBoltOns: boltOns.map((boltOn) => ({
        status: boltOn.status,
        entitlementKeys: boltOn.purchasedEntitlementKeys || [],
      })),
    }),
  };
}

export async function listClubMembershipSubscriptions(params: { actorUserId: string; clubId: string }) {
  await requireClubStaff(params.actorUserId, params.clubId);
  const rows = await db
    .select()
    .from(membershipSubscriptions)
    .where(eq(membershipSubscriptions.clubId, params.clubId))
    .orderBy(desc(membershipSubscriptions.createdAt));
  const subscriptions = [];
  for (const row of rows) {
    const view = await loadSubscriptionView(row.id);
    const player = await storage.getPlayer(row.playerId);
    subscriptions.push({ ...view, playerName: player?.name || "Player" });
  }
  return subscriptions;
}

async function loadOwnedSubscription(actorUserId: string, subscriptionId: string) {
  const view = await loadSubscriptionView(subscriptionId);
  if (!(await storage.isPlayerGuardian(view.playerId, actorUserId))) {
    throw new MembershipPackageError("You can only manage memberships for your own children", 403);
  }
  return view;
}

export async function pauseMembershipSubscription(params: { actorUserId: string; subscriptionId: string }) {
  const subscription = await loadOwnedSubscription(params.actorUserId, params.subscriptionId);
  if (!subscription.purchasedAllowPause) {
    throw new MembershipPackageError("This package does not allow pauses", 400);
  }
  if (subscription.status !== "active" && subscription.status !== "cancel_pending") {
    throw new MembershipPackageError("Only an active membership can be paused", 400);
  }
  await db.update(membershipSubscriptions).set({
    status: "paused",
    pausedAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(membershipSubscriptions.id, subscription.id));
  return loadSubscriptionView(subscription.id);
}

export async function resumeMembershipSubscription(params: { actorUserId: string; subscriptionId: string }) {
  const subscription = await loadOwnedSubscription(params.actorUserId, params.subscriptionId);
  if (subscription.status !== "paused") {
    throw new MembershipPackageError("Only a paused membership can be resumed", 400);
  }
  await db.update(membershipSubscriptions).set({
    status: subscription.cancelEffectiveAt ? "cancel_pending" : "active",
    pausedAt: null,
    updatedAt: new Date(),
  }).where(eq(membershipSubscriptions.id, subscription.id));
  return loadSubscriptionView(subscription.id);
}

export async function cancelMembershipSubscription(params: { actorUserId: string; subscriptionId: string }) {
  const subscription = await loadOwnedSubscription(params.actorUserId, params.subscriptionId);
  if (!subscription.purchasedAllowCancel) {
    throw new MembershipPackageError("This package does not allow cancellation", 400);
  }
  if (!isCurrentMembershipStatus(subscription.status)) {
    throw new MembershipPackageError("This membership is already cancelled", 400);
  }
  const requestedAt = new Date();
  const effectiveAt = new Date(requestedAt.getTime() + subscription.purchasedNoticePeriodDays * 24 * 60 * 60 * 1000);
  await db.update(membershipSubscriptions).set({
    status: "cancel_pending",
    cancelRequestedAt: requestedAt,
    cancelEffectiveAt: effectiveAt,
    updatedAt: new Date(),
  }).where(eq(membershipSubscriptions.id, subscription.id));
  return loadSubscriptionView(subscription.id);
}

export async function changeMembershipPackage(params: {
  actorUserId: string;
  subscriptionId: string;
  packageId: string;
  boltOnIds: string[];
}) {
  const subscription = await loadOwnedSubscription(params.actorUserId, params.subscriptionId);
  if (!subscription.purchasedAllowChange) {
    throw new MembershipPackageError("This package does not allow changes", 400);
  }
  if (!isCurrentMembershipStatus(subscription.status)) {
    throw new MembershipPackageError("Only a current membership can be changed", 400);
  }

  await db.transaction(async (tx) => {
    await tx.update(membershipSubscriptions).set({
      status: "cancelled",
      endedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(membershipSubscriptions.id, subscription.id));
    await tx.update(membershipSubscriptionBoltOns).set({
      status: "cancelled",
    }).where(eq(membershipSubscriptionBoltOns.subscriptionId, subscription.id));
    await tx.update(membershipPaymentScheduleItems).set({
      status: "cancelled",
      updatedAt: new Date(),
    }).where(and(
      eq(membershipPaymentScheduleItems.subscriptionId, subscription.id),
      inArray(membershipPaymentScheduleItems.status, ["pending", "overdue"]),
    ));
  });

  const created = await createSubscriptionFromSelection({
    actorUserId: params.actorUserId,
    playerId: subscription.playerId,
    clubId: subscription.clubId,
    packageId: params.packageId,
    boltOnIds: params.boltOnIds,
  });

  await db.update(membershipSubscriptions).set({
    replacedBySubscriptionId: created.id,
    updatedAt: new Date(),
  }).where(eq(membershipSubscriptions.id, subscription.id));

  return created;
}

export async function markMembershipScheduleItemOverdue(params: {
  actorUserId: string;
  scheduleItemId: string;
}) {
  const [item] = await db
    .select()
    .from(membershipPaymentScheduleItems)
    .where(eq(membershipPaymentScheduleItems.id, params.scheduleItemId))
    .limit(1);
  if (!item) throw new MembershipPackageError("Schedule item not found", 404);
  await requireClubStaff(params.actorUserId, item.clubId);
  if (item.status !== "pending") {
    throw new MembershipPackageError("Only a pending schedule item can be marked overdue", 400);
  }
  const [updated] = await db.update(membershipPaymentScheduleItems).set({
    status: "overdue",
    updatedAt: new Date(),
  }).where(eq(membershipPaymentScheduleItems.id, item.id)).returning();
  return updated;
}
