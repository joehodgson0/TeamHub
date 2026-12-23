export type MembershipVisibility = "trialist" | "full_member" | "expired_trialist" | null;

export type EventVisibilityViewer = {
  isStaffForTeam: (teamId: string) => boolean;
  membershipForTeam: (teamId: string) => MembershipVisibility;
  isStaffForClub?: (clubId: string) => boolean;
  membershipForClub?: (clubId: string) => MembershipVisibility;
};

export type VisibleEvent = {
  type: string;
  teamId?: string | null;
  clubId?: string | null;
};

export function isMatchEvent(type: string | null | undefined): boolean {
  return type === "match" || type === "tournament";
}

function canAccessByMembership(membership: MembershipVisibility, eventType: string): boolean {
  if (!membership || membership === "expired_trialist") return false;
  if (membership === "trialist") return !isMatchEvent(eventType);
  return membership === "full_member";
}

export function canViewerAccessEvent(
  viewer: EventVisibilityViewer,
  event: VisibleEvent,
): boolean {
  if (event.teamId) {
    if (viewer.isStaffForTeam(event.teamId)) return true;
    return canAccessByMembership(viewer.membershipForTeam(event.teamId), event.type);
  }

  if (!event.clubId) return false;
  if (viewer.isStaffForClub?.(event.clubId)) return true;
  return canAccessByMembership(viewer.membershipForClub?.(event.clubId) ?? null, event.type);
}

export function filterEventsForViewer<T extends VisibleEvent>(
  viewer: EventVisibilityViewer,
  events: T[],
): T[] {
  return events.filter((event) => canViewerAccessEvent(viewer, event));
}
