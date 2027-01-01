import assert from "node:assert/strict";
import test from "node:test";
import {
  canViewerAccessEvent,
  filterEventsForViewer,
  isMatchEvent,
} from "./trialist-event-access.ts";

const training = { id: "evt-training", type: "training", teamId: "team-a" };
const match = { id: "evt-match", type: "match", teamId: "team-a" };
const tournament = { id: "evt-tournament", type: "tournament", teamId: "team-a" };
const otherTeamMatch = { id: "evt-other", type: "match", teamId: "team-b" };

test("matches and tournaments are hidden from trialists while training remains visible", () => {
  assert.equal(isMatchEvent("match"), true);
  assert.equal(isMatchEvent("tournament"), true);
  assert.equal(isMatchEvent("training"), false);

  const trialistViewer = {
    isStaffForTeam: () => false,
    membershipForTeam: (teamId: string) => teamId === "team-a" ? "trialist" as const : null,
  };

  assert.equal(canViewerAccessEvent(trialistViewer, training), true);
  assert.equal(canViewerAccessEvent(trialistViewer, match), false);
  assert.equal(canViewerAccessEvent(trialistViewer, tournament), false);
  assert.deepEqual(
    filterEventsForViewer(trialistViewer, [training, match, tournament]).map((event) => event.id),
    ["evt-training"],
  );
});

test("full members and assigned staff can retrieve matches", () => {
  const fullMemberViewer = {
    isStaffForTeam: () => false,
    membershipForTeam: () => "full_member" as const,
  };
  const coachViewer = {
    isStaffForTeam: (teamId: string) => teamId === "team-a",
    membershipForTeam: () => "trialist" as const,
  };

  assert.equal(canViewerAccessEvent(fullMemberViewer, match), true);
  assert.equal(canViewerAccessEvent(coachViewer, match), true);
  assert.equal(canViewerAccessEvent(coachViewer, otherTeamMatch), false);
});

test("a parent with one full-member child and one trialist on the same team can still see matches", () => {
  const mixedViewer = {
    isStaffForTeam: () => false,
    membershipForTeam: () => "full_member" as const,
  };
  assert.equal(canViewerAccessEvent(mixedViewer, match), true);
});

test("expired trialists cannot retrieve training or matches", () => {
  const expiredViewer = {
    isStaffForTeam: () => false,
    membershipForTeam: () => "expired_trialist" as const,
  };
  assert.equal(canViewerAccessEvent(expiredViewer, training), false);
  assert.equal(canViewerAccessEvent(expiredViewer, match), false);
});

test("trialists can see club-wide training and social events but not club-wide matches or tournaments", () => {
  const trialistViewer = {
    isStaffForTeam: () => false,
    membershipForTeam: (teamId: string) => teamId === "team-a" ? "trialist" as const : null,
    isStaffForClub: () => false,
    membershipForClub: (clubId: string) => clubId === "club-a" ? "trialist" as const : null,
  };
  const clubTraining = { id: "club-training", type: "training", teamId: null, clubId: "club-a" };
  const clubSocial = { id: "club-social", type: "social", teamId: null, clubId: "club-a" };
  const clubMatch = { id: "club-match", type: "match", teamId: null, clubId: "club-a" };
  const clubTournament = { id: "club-tournament", type: "tournament", teamId: null, clubId: "club-a" };
  const otherClubTraining = { id: "other-club-training", type: "training", teamId: null, clubId: "club-b" };

  assert.equal(canViewerAccessEvent(trialistViewer, clubTraining), true);
  assert.equal(canViewerAccessEvent(trialistViewer, clubSocial), true);
  assert.equal(canViewerAccessEvent(trialistViewer, clubMatch), false);
  assert.equal(canViewerAccessEvent(trialistViewer, clubTournament), false);
  assert.equal(canViewerAccessEvent(trialistViewer, otherClubTraining), false);
  assert.deepEqual(
    filterEventsForViewer(trialistViewer, [clubTraining, clubSocial, clubMatch, clubTournament, training, match]).map((event) => event.id),
    ["club-training", "club-social", "evt-training"],
  );
});
