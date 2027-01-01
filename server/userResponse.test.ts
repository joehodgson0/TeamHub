import assert from "node:assert/strict";
import { test } from "node:test";
import { userWithoutSecret } from "./userResponse.ts";

test("drops a password hash from a user payload and leaves the other fields", () => {
  const safe = userWithoutSecret({
    id: "user_1",
    email: "alex@example.com",
    roles: ["coach"],
    password: "hashed-secret",
  });
  assert.equal("password" in (safe as object), false);
  assert.equal(safe.email, "alex@example.com");
  assert.deepEqual(safe.roles, ["coach"]);
});

test("leaves a missing user untouched", () => {
  assert.equal(userWithoutSecret(null), null);
  assert.equal(userWithoutSecret(undefined), undefined);
});
