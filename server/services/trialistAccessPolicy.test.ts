import assert from "node:assert/strict";
import test from "node:test";
import { canCoachReviewTrialistInvite, canParentRequestTrialistInvite } from "./trialistAccessPolicy";

test("only parent accounts can submit trialist requests", () => {
  assert.equal(canParentRequestTrialistInvite(["parent"]), true);
  assert.equal(canParentRequestTrialistInvite(["coach"]), false);
  assert.equal(canParentRequestTrialistInvite(undefined), false);
});

test("only coaches assigned to the request team can review trialist requests", () => {
  assert.equal(canCoachReviewTrialistInvite(["coach"], ["team-a"], "team-a"), true);
  assert.equal(canCoachReviewTrialistInvite(["coach"], ["team-b"], "team-a"), false);
  assert.equal(canCoachReviewTrialistInvite(["parent"], ["team-a"], "team-a"), false);
  assert.equal(canCoachReviewTrialistInvite(["admin"], ["team-a"], "team-a"), false);
});
