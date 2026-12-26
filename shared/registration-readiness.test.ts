import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateRegistrationReadiness,
  isRegistrationFormComplete,
  registrationMissingLabel,
  type RegistrationReadinessInput,
} from "./registration-readiness.ts";

const completePlayer = {
  firstName: "Ava",
  lastName: "Cole",
  dateOfBirth: new Date("2016-04-12"),
  townCity: "Beckenham",
  countyRegion: "Kent",
  postCode: "BR3 1AA",
  country: "United Kingdom",
  emergencyContacts: [{ firstName: "Sam", lastName: "Cole", mobilePhone: "07700900123" }],
};

function readyInput(overrides: Partial<RegistrationReadinessInput> = {}): RegistrationReadinessInput {
  return {
    player: completePlayer,
    requiredPolicyIds: ["policy-conduct", "policy-parental"],
    acceptedRequiredPolicyIds: ["policy-conduct", "policy-parental"],
    hasPaymentSchedule: true,
    initialPaymentPaid: true,
    hasPaymentWaiver: false,
    ...overrides,
  };
}

test("forms are incomplete when emergency contact or address fields are missing", () => {
  assert.equal(isRegistrationFormComplete(completePlayer), true);
  assert.equal(isRegistrationFormComplete({ ...completePlayer, postCode: "" }), false);
  assert.equal(isRegistrationFormComplete({ ...completePlayer, emergencyContacts: [] }), false);
  assert.equal(
    isRegistrationFormComplete({
      ...completePlayer,
      emergencyContacts: [{ firstName: "Sam", lastName: "Cole", mobilePhone: "" }],
    }),
    false,
  );
});

test("promotion readiness requires forms, required consent, a payment schedule, and paid initial payment or a waiver", () => {
  assert.equal(evaluateRegistrationReadiness(readyInput()).ready, true);

  const missingForms = evaluateRegistrationReadiness(readyInput({ player: { ...completePlayer, townCity: "" } }));
  assert.equal(missingForms.ready, false);
  assert.ok(missingForms.missing.includes("forms"));

  const missingConsent = evaluateRegistrationReadiness(readyInput({ acceptedRequiredPolicyIds: ["policy-conduct"] }));
  assert.equal(missingConsent.ready, false);
  assert.ok(missingConsent.missing.includes("required_consent"));

  const missingSchedule = evaluateRegistrationReadiness(readyInput({ hasPaymentSchedule: false, initialPaymentPaid: false }));
  assert.equal(missingSchedule.ready, false);
  assert.ok(missingSchedule.missing.includes("payment_schedule"));

  const unpaidWithoutWaiver = evaluateRegistrationReadiness(readyInput({ initialPaymentPaid: false, hasPaymentWaiver: false }));
  assert.equal(unpaidWithoutWaiver.ready, false);
  assert.ok(unpaidWithoutWaiver.missing.includes("initial_payment"));
});

test("a payment schedule alone is not enough and a waiver does not waive forms or the schedule", () => {
  const scheduleOnly = evaluateRegistrationReadiness(readyInput({
    initialPaymentPaid: false,
    hasPaymentWaiver: false,
  }));
  assert.equal(scheduleOnly.ready, false);

  const waivedButIncompleteForms = evaluateRegistrationReadiness(readyInput({
    player: { ...completePlayer, emergencyContacts: [] },
    initialPaymentPaid: false,
    hasPaymentWaiver: true,
  }));
  assert.equal(waivedButIncompleteForms.ready, false);
  assert.ok(waivedButIncompleteForms.missing.includes("forms"));

  const waivedWithoutSchedule = evaluateRegistrationReadiness(readyInput({
    hasPaymentSchedule: false,
    initialPaymentPaid: false,
    hasPaymentWaiver: true,
  }));
  assert.equal(waivedWithoutSchedule.ready, false);
  assert.ok(waivedWithoutSchedule.missing.includes("payment_schedule"));

  const waivedAndOtherwiseReady = evaluateRegistrationReadiness(readyInput({
    initialPaymentPaid: false,
    hasPaymentWaiver: true,
  }));
  assert.equal(waivedAndOtherwiseReady.ready, true);
});

test("missing readiness keys have staff-facing labels", () => {
  assert.equal(registrationMissingLabel("forms"), "Complete player, emergency and medical forms");
  assert.equal(registrationMissingLabel("required_consent"), "Accept required club policies");
  assert.equal(registrationMissingLabel("payment_schedule"), "Choose a membership package or fee schedule");
  assert.equal(registrationMissingLabel("initial_payment"), "Pay the initial fee or ask the club for a waiver");
});

test("declining an optional policy does not appear in required readiness checks", () => {
  const result = evaluateRegistrationReadiness(readyInput({
    requiredPolicyIds: ["policy-conduct"],
    acceptedRequiredPolicyIds: ["policy-conduct"],
  }));
  assert.equal(result.ready, true);
});
