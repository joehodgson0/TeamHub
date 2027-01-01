import assert from "node:assert/strict";
import test from "node:test";
import {
  latestConsentResponse,
  outstandingConsentActions,
  requiredConsentSatisfied,
} from "./consent-rules.ts";

const requiredPolicy = { id: "policy-conduct", required: true, currentVersion: 2 };
const optionalPolicy = { id: "policy-photo", required: false, currentVersion: 1 };

test("one linked guardian accepting the current required version is sufficient", () => {
  const responses = [
    {
      policyId: "policy-conduct",
      version: 2,
      guardianUserId: "guardian-a",
      response: "accepted" as const,
      createdAt: new Date("2026-08-01T10:00:00Z"),
    },
  ];
  assert.equal(requiredConsentSatisfied(requiredPolicy, responses), true);
});

test("declining an optional permission does not block required consent", () => {
  const responses = [
    {
      policyId: "policy-photo",
      version: 1,
      guardianUserId: "guardian-a",
      response: "declined" as const,
      createdAt: new Date("2026-08-01T10:00:00Z"),
    },
  ];
  assert.equal(requiredConsentSatisfied(optionalPolicy, responses), true);
  assert.equal(requiredConsentSatisfied(requiredPolicy, responses), false);
});

test("publishing a new version creates an outstanding re-acceptance action and keeps prior history", () => {
  const history = [
    {
      policyId: "policy-conduct",
      version: 1,
      guardianUserId: "guardian-a",
      response: "accepted" as const,
      createdAt: new Date("2026-07-01T10:00:00Z"),
    },
  ];
  assert.equal(latestConsentResponse(history, "policy-conduct")?.version, 1);
  assert.equal(requiredConsentSatisfied(requiredPolicy, history), false);

  const outstanding = outstandingConsentActions({
    policies: [requiredPolicy, optionalPolicy],
    responses: history,
  });
  assert.deepEqual(outstanding.map((item) => item.policyId).sort(), ["policy-conduct", "policy-photo"]);
  assert.equal(history[0]?.response, "accepted");
});

test("updating a response appends a later record without rewriting the earlier one", () => {
  const history = [
    {
      policyId: "policy-photo",
      version: 1,
      guardianUserId: "guardian-a",
      response: "accepted" as const,
      createdAt: new Date("2026-07-01T10:00:00Z"),
    },
    {
      policyId: "policy-photo",
      version: 1,
      guardianUserId: "guardian-a",
      response: "declined" as const,
      createdAt: new Date("2026-08-01T10:00:00Z"),
    },
  ];
  const latest = latestConsentResponse(history, "policy-photo");
  assert.equal(latest?.response, "declined");
  assert.equal(history[0]?.response, "accepted");
});
