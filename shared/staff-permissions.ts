/**
 * TiDI FR-14 Phase 1 staff role matrix.
 *
 * FR-14-D1 is still open, so these defaults are the working launch rules.
 * Change ROLE_PERMISSIONS and FIELD_VISIBILITY here; server routes, exports
 * and navigation all read this module.
 */

export const APP_ROLES = [
  "parent",
  "coach",
  "headCoach",
  "secretary",
  "welfareOfficer",
  "director",
  "clubManager",
  "finance",
  "admin",
] as const;
export type AppRole = (typeof APP_ROLES)[number];

export const CLUB_MEMBERSHIP_ROLES = [
  "coach",
  "parent",
  "clubManager",
  "headCoach",
  "secretary",
  "welfareOfficer",
  "director",
  "finance",
] as const;
export type ClubMembershipRole = (typeof CLUB_MEMBERSHIP_ROLES)[number];

/** Roles a club manager may grant or remove. Club manager and admin stay on separate flows. */
export const ASSIGNABLE_STAFF_ROLES = [
  "coach",
  "headCoach",
  "secretary",
  "welfareOfficer",
  "director",
  "finance",
] as const;
export type AssignableStaffRole = (typeof ASSIGNABLE_STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<AppRole, string> = {
  clubManager: "Club manager",
  director: "Director",
  headCoach: "Head coach",
  coach: "Coach",
  secretary: "Secretary",
  welfareOfficer: "Welfare officer",
  finance: "Finance",
  admin: "Admin",
  parent: "Parent",
};

export const STAFF_ROLE_ORDER: AppRole[] = [
  "clubManager",
  "director",
  "headCoach",
  "coach",
  "secretary",
  "welfareOfficer",
  "finance",
  "admin",
  "parent",
];

export const PERMISSIONS = [
  "registrations.view",
  "registrations.manage",
  "registrations.promote",
  "consent.view",
  "consent.manage",
  "medical.view",
  "contact.view",
  "welfare.export",
  "fees.view",
  "fees.manage",
  "squad.view",
  "squad.manage",
  "events.view",
  "events.manageClub",
  "admin.dashboard",
  "admin.export.general",
  "admin.export.finance",
  "admin.export.welfare",
  "staff.manage",
  "policies.manage",
  "kit.catalogue.manage",
  "kit.orders.view",
  "kit.orders.manage",
  "kit.export",
  "messages.send.club",
  "messages.send.teams",
  "messages.send.children",
  "messages.send.package",
  "messages.attachPolicy",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/**
 * Default launch matrix. Club managers keep the access they already have,
 * including welfare exports. Narrower staff roles receive only the work
 * their title needs.
 */
export const ROLE_PERMISSIONS: Record<AppRole, readonly Permission[]> = {
  parent: ["registrations.view", "consent.view", "fees.view", "squad.view", "events.view"],
  coach: [
    "registrations.view",
    "registrations.promote",
    "consent.view",
    "contact.view",
    "squad.view",
    "squad.manage",
    "events.view",
    "admin.dashboard",
    "admin.export.general",
    "messages.send.teams",
  ],
  headCoach: [
    "registrations.view",
    "registrations.promote",
    "consent.view",
    "contact.view",
    "squad.view",
    "squad.manage",
    "events.view",
    "admin.dashboard",
    "admin.export.general",
    "messages.send.teams",
    "messages.send.children",
  ],
  secretary: [
    "registrations.view",
    "registrations.manage",
    "consent.view",
    "consent.manage",
    "contact.view",
    "fees.view",
    "squad.view",
    "squad.manage",
    "events.view",
    "events.manageClub",
    "admin.dashboard",
    "admin.export.general",
    "policies.manage",
    "kit.catalogue.manage",
    "kit.orders.view",
    "kit.orders.manage",
    "kit.export",
    "messages.send.club",
    "messages.send.teams",
    "messages.send.children",
    "messages.send.package",
    "messages.attachPolicy",
  ],
  welfareOfficer: [
    "registrations.view",
    "consent.view",
    "medical.view",
    "contact.view",
    "welfare.export",
    "events.view",
    "admin.dashboard",
    "admin.export.general",
    "admin.export.welfare",
    "messages.send.club",
    "messages.send.teams",
    "messages.send.children",
  ],
  director: [
    "registrations.view",
    "consent.view",
    "fees.view",
    "squad.view",
    "events.view",
    "events.manageClub",
    "admin.dashboard",
    "admin.export.general",
    "admin.export.finance",
    "kit.orders.view",
    "messages.send.club",
    "messages.send.teams",
  ],
  clubManager: [...PERMISSIONS],
  finance: ["fees.view", "fees.manage", "admin.dashboard", "admin.export.finance", "kit.orders.view", "kit.export", "messages.send.package"],
  admin: [...PERMISSIONS],
};

export const MEDICAL_PLAYER_FIELDS = [
  "doctorName",
  "doctorPhone",
  "doctorAddress",
  "additionalRequirements",
  "declaredLearningDisability",
  "additionalInformation",
  "consentMedical",
] as const;

export const CONTACT_PLAYER_FIELDS = [
  "dateOfBirth",
  "faNumber",
  "streetAddress1",
  "streetAddress2",
  "streetAddress3",
  "streetAddress4",
  "townCity",
  "countyRegion",
  "postCode",
  "country",
  "emergencyContacts",
  "consentPhotograph",
  "consentSocialMedia",
] as const;

export type FieldVisibility = {
  medical: boolean;
  contact: boolean;
};

export function isAppRole(value: string): value is AppRole {
  return (APP_ROLES as readonly string[]).includes(value);
}

export function isAssignableStaffRole(value: string): value is AssignableStaffRole {
  return (ASSIGNABLE_STAFF_ROLES as readonly string[]).includes(value);
}

export function staffRoleLabel(role: string): string {
  return isAppRole(role) ? STAFF_ROLE_LABELS[role] : role;
}

export function permissionsForRoles(roles: readonly string[] | null | undefined): Set<Permission> {
  const granted = new Set<Permission>();
  for (const role of roles || []) {
    if (!isAppRole(role)) continue;
    for (const permission of ROLE_PERMISSIONS[role]) granted.add(permission);
  }
  return granted;
}

export function hasPermission(roles: readonly string[] | null | undefined, permission: Permission): boolean {
  return permissionsForRoles(roles).has(permission);
}

export function canViewMedicalFields(roles: readonly string[] | null | undefined): boolean {
  return hasPermission(roles, "medical.view");
}

export function canViewContactFields(roles: readonly string[] | null | undefined): boolean {
  return hasPermission(roles, "contact.view");
}

export function canExportWelfare(roles: readonly string[] | null | undefined): boolean {
  return hasPermission(roles, "welfare.export") || hasPermission(roles, "admin.export.welfare");
}

export function canAssignStaffRoles(roles: readonly string[] | null | undefined): boolean {
  return hasPermission(roles, "staff.manage");
}

export const MESSAGE_AUDIENCE_PERMISSIONS = {
  club: "messages.send.club",
  teams: "messages.send.teams",
  children: "messages.send.children",
  package: "messages.send.package",
} as const;

export function canSendClubMessageAudience(
  roles: readonly string[] | null | undefined,
  audience: keyof typeof MESSAGE_AUDIENCE_PERMISSIONS,
): boolean {
  return hasPermission(roles, MESSAGE_AUDIENCE_PERMISSIONS[audience]);
}

export function canSendAnyClubMessage(roles: readonly string[] | null | undefined): boolean {
  return (Object.keys(MESSAGE_AUDIENCE_PERMISSIONS) as Array<keyof typeof MESSAGE_AUDIENCE_PERMISSIONS>)
    .some((audience) => canSendClubMessageAudience(roles, audience));
}

export function canAttachMessagePolicy(roles: readonly string[] | null | undefined): boolean {
  return hasPermission(roles, "messages.attachPolicy");
}

export function fieldVisibilityForRoles(roles: readonly string[] | null | undefined): FieldVisibility {
  return {
    medical: canViewMedicalFields(roles),
    contact: canViewContactFields(roles),
  };
}

export function minimisePlayerFields<T extends Record<string, unknown>>(
  player: T,
  roles: readonly string[] | null | undefined,
  options?: { fullAccess?: boolean },
): T {
  if (options?.fullAccess) return { ...player };
  const visibility = fieldVisibilityForRoles(roles);
  const copy: Record<string, unknown> = { ...player };
  if (!visibility.medical) {
    for (const field of MEDICAL_PLAYER_FIELDS) delete copy[field];
  }
  if (!visibility.contact) {
    for (const field of CONTACT_PLAYER_FIELDS) delete copy[field];
  }
  return copy as T;
}

export const NAV_PERMISSIONS: Record<string, Permission | "always" | "parent" | "staff.manage"> = {
  "/dashboard": "always",
  "/administration": "admin.dashboard",
  "/staff": "staff.manage",
  "/kit-shop": "parent",
  "/kit-catalogue": "kit.catalogue.manage",
  "/kit-orders": "kit.orders.view",
  "/club": "always",
  "/team": "always",
  "/events": "events.view",
  "/squad-numbers": "squad.view",
  "/memberships": "always",
  "/fees": "fees.view",
  "/payments": "fees.view",
  "/club-manager/status": "always",
  "/policies": "policies.manage",
  "/dependents": "parent",
  "/posts": "always",
  "/messages": "always",
  "/settings": "always",
};

export function canSeeNavItem(path: string, roles: readonly string[] | null | undefined): boolean {
  const rule = NAV_PERMISSIONS[path];
  if (!rule || rule === "always") {
    if (path === "/club") return hasPermission(roles, "staff.manage") || (roles || []).includes("admin");
    if (path === "/dashboard") return !(hasPermission(roles, "fees.view") && !hasPermission(roles, "registrations.view") && !(roles || []).includes("parent") && !(roles || []).includes("coach"));
    if (path === "/memberships") return (roles || []).includes("parent") || hasPermission(roles, "registrations.manage") || canAssignStaffRoles(roles);
    if (path === "/team") return (roles || []).includes("parent") || (roles || []).includes("coach") || (roles || []).includes("headCoach");
    if (path === "/posts") return (roles || []).includes("parent") || (roles || []).includes("coach") || (roles || []).includes("headCoach");
    if (path === "/club-manager/status") return (roles || []).includes("parent") || (roles || []).includes("coach") || canAssignStaffRoles(roles) || (roles || []).includes("admin");
    return true;
  }
  if (rule === "parent") return (roles || []).includes("parent");
  if (rule === "staff.manage") return canAssignStaffRoles(roles);
  return hasPermission(roles, rule);
}

export function clubWideStaffRoles(): AppRole[] {
  return ["headCoach", "secretary", "welfareOfficer", "director", "clubManager", "admin"];
}

export function isClubWideStaffRole(role: string): boolean {
  return clubWideStaffRoles().includes(role as AppRole);
}
