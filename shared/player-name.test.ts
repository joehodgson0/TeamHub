import assert from "node:assert/strict";
import test from "node:test";
import { splitPlayerName } from "./player-name.ts";

test("trialist invite names populate first and last name from the child's full name", () => {
  assert.deepEqual(splitPlayerName("  Ava   Cole "), {
    name: "Ava Cole",
    firstName: "Ava",
    lastName: "Cole",
  });
  assert.deepEqual(splitPlayerName("Mia"), {
    name: "Mia",
    firstName: "Mia",
    lastName: "Mia",
  });
});
