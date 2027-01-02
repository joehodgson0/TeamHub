import assert from "node:assert/strict";
import test from "node:test";
import {
  dependentStatusBadges,
  isMedicalDetailsComplete,
  membershipStatusLabel,
} from "./dependent-status.ts";

test("a current trialist with incomplete consent and medical details shows both outstanding badges", () => {
  const badges = dependentStatusBadges({
    membershipStatus: "trialist",
    registrationStatus: "in_progress",
    ready: false,
    trialExpiresAt: "2027-03-01T00:00:00.000Z",
    now: new Date("2027-01-02T00:00:00.000Z"),
    outstandingRequiredConsent: true,
    medicalComplete: false,
  });

  assert.equal(badges.membershipLabel, "Trialist");
  assert.equal(badges.consentIncomplete, true);
  assert.equal(badges.medicalIncomplete, true);
  assert.deepEqual(badges.labels, ["Trialist", "Consent incomplete", "Medical incomplete"]);
});

test("a ready trialist is labelled pending approval until a coach promotes them", () => {
  assert.equal(
    membershipStatusLabel({
      membershipStatus: "trialist",
      registrationStatus: "ready",
      ready: true,
      trialExpiresAt: null,
      now: new Date("2027-01-02T00:00:00.000Z"),
    }),
    "Pending approval",
  );
});

test("a promoted player is labelled registered or active", () => {
  assert.equal(
    membershipStatusLabel({
      membershipStatus: "full_member",
      registrationStatus: "promoted",
      ready: true,
      trialExpiresAt: null,
    }),
    "Registered / Active",
  );
});

test("an expired trial stays labelled expired even if registration later becomes ready", () => {
  assert.equal(
    membershipStatusLabel({
      membershipStatus: "trialist",
      registrationStatus: "ready",
      ready: true,
      trialExpiresAt: "2026-12-01T00:00:00.000Z",
      now: new Date("2027-01-02T00:00:00.000Z"),
    }),
    "Expired trialist",
  );
});

test("medical details are complete only when GP name and at least one medical note field are present", () => {
  assert.equal(isMedicalDetailsComplete({
    doctorName: "Dr Patel",
    additionalInformation: "Uses a blue inhaler before matches",
  }), true);
  assert.equal(isMedicalDetailsComplete({
    doctorName: "Dr Patel",
    additionalRequirements: "Peanut allergy",
  }), true);
  assert.equal(isMedicalDetailsComplete({
    doctorName: "",
    additionalInformation: "Uses a blue inhaler before matches",
  }), false);
  assert.equal(isMedicalDetailsComplete({
    doctorName: "Dr Patel",
    additionalInformation: "",
    additionalRequirements: "",
  }), false);
});
