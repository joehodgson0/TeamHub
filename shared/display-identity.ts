export type DisplayUser = {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  name?: string | null;
};

export function displayUserName(user: DisplayUser | null | undefined): string {
  const fullName = [user?.firstName, user?.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  if (fullName) return fullName;
  if (user?.name?.trim()) return user.name.trim();
  const emailLocal = user?.email?.split("@")[0]?.trim();
  if (emailLocal) return emailLocal;
  return "Account";
}

const ROLE_LABELS: Record<string, string> = {
  clubManager: "Club manager",
  coach: "Coach",
  parent: "Parent",
  finance: "Finance",
  admin: "Admin",
};

const ROLE_ORDER = ["clubManager", "coach", "parent", "finance", "admin"] as const;

export function displayRoleLabels(roles: string[] | null | undefined): string {
  if (!roles?.length) return "Member";
  const labels = ROLE_ORDER.filter((role) => roles.includes(role)).map((role) => ROLE_LABELS[role]);
  return labels.length ? labels.join(" · ") : "Member";
}
