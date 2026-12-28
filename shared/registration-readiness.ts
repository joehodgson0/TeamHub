export type RegistrationFormPlayer = {
  firstName?: string | null;
  lastName?: string | null;
  dateOfBirth?: Date | string | null;
  townCity?: string | null;
  countyRegion?: string | null;
  postCode?: string | null;
  country?: string | null;
  emergencyContacts?: Array<{
    firstName?: string | null;
    lastName?: string | null;
    mobilePhone?: string | null;
  }> | null;
};

export type RegistrationReadinessInput = {
  player: RegistrationFormPlayer;
  requiredPolicyIds: string[];
  acceptedRequiredPolicyIds: string[];
  hasPaymentSchedule: boolean;
  initialPaymentPaid: boolean;
  hasPaymentWaiver: boolean;
};

export type RegistrationReadinessResult = {
  ready: boolean;
  missing: Array<"forms" | "required_consent" | "payment_schedule" | "initial_payment">;
  checks: {
    forms: boolean;
    requiredConsent: boolean;
    paymentSchedule: boolean;
    initialPaymentOrWaiver: boolean;
  };
};

function filled(value: string | null | undefined): boolean {
  return Boolean(value && value.trim());
}

export function isRegistrationFormComplete(player: RegistrationFormPlayer): boolean {
  if (!filled(player.firstName) || !filled(player.lastName) || !player.dateOfBirth) return false;
  if (!filled(player.townCity) || !filled(player.countyRegion) || !filled(player.postCode) || !filled(player.country)) {
    return false;
  }
  const contacts = player.emergencyContacts || [];
  return contacts.some((contact) => filled(contact.firstName) && filled(contact.lastName) && filled(contact.mobilePhone));
}

export const REGISTRATION_MISSING_LABELS: Record<RegistrationReadinessResult["missing"][number], string> = {
  forms: "Complete player, emergency and medical forms",
  required_consent: "Accept required club policies",
  payment_schedule: "Choose a membership package or fee schedule",
  initial_payment: "Pay the initial fee or ask the club for a waiver",
};

export function registrationMissingLabel(key: string): string {
  return REGISTRATION_MISSING_LABELS[key as RegistrationReadinessResult["missing"][number]] || key;
}

export function evaluateRegistrationReadiness(input: RegistrationReadinessInput): RegistrationReadinessResult {
  const forms = isRegistrationFormComplete(input.player);
  const accepted = new Set(input.acceptedRequiredPolicyIds);
  const requiredConsent = input.requiredPolicyIds.every((policyId) => accepted.has(policyId));
  const paymentSchedule = input.hasPaymentSchedule;
  const initialPaymentOrWaiver = input.initialPaymentPaid || input.hasPaymentWaiver;
  const missing: RegistrationReadinessResult["missing"] = [];
  if (!forms) missing.push("forms");
  if (!requiredConsent) missing.push("required_consent");
  if (!paymentSchedule) missing.push("payment_schedule");
  if (!initialPaymentOrWaiver) missing.push("initial_payment");
  return {
    ready: missing.length === 0,
    missing,
    checks: { forms, requiredConsent, paymentSchedule, initialPaymentOrWaiver },
  };
}
