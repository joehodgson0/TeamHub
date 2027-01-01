import assert from "node:assert/strict";
import test from "node:test";
import { startPlayerRegistrationSchema } from "./schema.ts";

test("POST registration payloads require a name, date of birth, and team code", () => {
  const valid = startPlayerRegistrationSchema.safeParse({
    name: "Ava Cole",
    dateOfBirth: "2016-04-12",
    teamCode: "U10ABC",
  });
  assert.equal(valid.success, true);

  const missing = startPlayerRegistrationSchema.safeParse({ name: "", teamCode: "" });
  assert.equal(missing.success, false);
});
