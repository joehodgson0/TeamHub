export type MembershipVisibility = "trialist" | "full_member" | "expired_trialist" | null;

export type EventVisibilityViewer = {
  isStaffForTeam: (teamId: string) => boolean;
  membershipForTeam: (teamId: string) => MembershipVisibility;
};

export function isMatchEvent(type: string | null | undefined): boolean {
  return type === "match" || type === "tournament";
}

export function canViewerAccessEvent(
  viewer: EventVisibilityViewer,
  event: { type: string; teamId: string },
): boolean {
  if (viewer.isStaffForTeam(event.teamId)) return true;
  const membership = viewer.membershipForTeam(event.teamId);
  if (!membership || membership === "expired_trialist") return false;
  if (membership === "trialist") return !isMatchEvent(event.type);
  return membership === "full_member";
}

export function filterEventsForViewer<T extends { type: string; teamId: string }>(
  viewer: EventVisibilityViewer,
  events: T[],
): T[] {
  return events.filter((event) => canViewerAccessEvent(viewer, event));
}
