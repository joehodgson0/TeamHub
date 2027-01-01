export function isClubWideEvent(event: { teamId?: string | null; clubId?: string | null }): boolean {
  return !event.teamId && Boolean(event.clubId);
}

export function eventMatchesTeamFilter(
  event: { teamId?: string | null },
  allowedTeamIds: Iterable<string>,
): boolean {
  if (!event.teamId) return true;
  const allowed = allowedTeamIds instanceof Set ? allowedTeamIds : new Set(allowedTeamIds);
  return allowed.has(event.teamId);
}
