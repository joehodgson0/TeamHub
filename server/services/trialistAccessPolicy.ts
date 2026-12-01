export function canParentRequestTrialistInvite(roles: readonly string[] | undefined): boolean {
  return Boolean(roles?.includes("parent"));
}

export function canCoachReviewTrialistInvite(
  roles: readonly string[] | undefined,
  assignedTeamIds: readonly string[] | undefined,
  requestTeamId: string,
): boolean {
  return Boolean(roles?.includes("coach") && assignedTeamIds?.includes(requestTeamId));
}
