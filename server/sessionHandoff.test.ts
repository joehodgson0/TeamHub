import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createWebsiteSessionHandoff,
  readWebsiteSessionHandoff,
  WEBSITE_HANDOFF_TTL_MS,
} from "./sessionHandoff";

const secret = "test-only-session-secret";
const handoff = {
  sessionId: "opaque-session-id",
  nonce: "0123456789abcdef0123456789abcdef",
  origin: "https://tidisportsacademy.co.uk",
  expiresAt: 2_000_000,
};

test("website session handoff token round-trips encrypted claims", () => {
  const token = createWebsiteSessionHandoff(handoff, secret);

  assert.notEqual(token, JSON.stringify(handoff));
  assert.deepEqual(readWebsiteSessionHandoff(token, secret, 1_000_000), handoff);
});

test("website session handoff rejects tampering and a different secret", () => {
  const token = createWebsiteSessionHandoff(handoff, secret);
  const tampered = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;

  assert.equal(readWebsiteSessionHandoff(tampered, secret, 1_000_000), null);
  assert.equal(readWebsiteSessionHandoff(token, "another-secret", 1_000_000), null);
});

test("website session handoff rejects expired tokens", () => {
  const token = createWebsiteSessionHandoff(handoff, secret);

  assert.equal(readWebsiteSessionHandoff(token, secret, handoff.expiresAt), null);
});

test("handoff expiration is short and suitable for one-time browser transfer", () => {
  assert.equal(WEBSITE_HANDOFF_TTL_MS, 2 * 60 * 1000);
});
