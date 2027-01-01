import assert from "node:assert/strict";
import test from "node:test";
import { displayRoleLabels, displayUserName } from "./display-identity.ts";

test("signed-in header uses first and last name instead of a generic User label", () => {
  assert.equal(displayUserName({ firstName: "Priya", lastName: "Shah", email: "priya@example.test" }), "Priya Shah");
  assert.equal(displayUserName({ firstName: "Priya", email: "priya@example.test" }), "Priya");
  assert.equal(displayUserName({ email: "club.manager@example.test" }), "club.manager");
  assert.equal(displayUserName({}), "Account");
});

test("role labels distinguish club manager, coach, parent, and finance", () => {
  assert.equal(displayRoleLabels(["clubManager"]), "Club manager");
  assert.equal(displayRoleLabels(["coach"]), "Coach");
  assert.equal(displayRoleLabels(["parent"]), "Parent");
  assert.equal(displayRoleLabels(["finance"]), "Finance");
  assert.equal(displayRoleLabels(["coach", "parent"]), "Coach · Parent");
  assert.equal(displayRoleLabels(["clubManager", "coach"]), "Club manager · Coach");
});
