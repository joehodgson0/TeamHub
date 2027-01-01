import { STAFF_ROLE_LABELS, STAFF_ROLE_ORDER } from "./staff-permissions";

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

export function displayRoleLabels(roles: string[] | null | undefined): string {
  if (!roles?.length) return "Member";
  const labels = STAFF_ROLE_ORDER.filter((role) => roles.includes(role)).map((role) => STAFF_ROLE_LABELS[role]);
  return labels.length ? labels.join(" · ") : "Member";
}
