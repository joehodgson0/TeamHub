export type MembershipBadgeInput = {
  membershipStatus?: string | null;
  registrationStatus?: string | null;
  ready?: boolean | null;
  trialExpiresAt?: string | Date | null;
  now?: Date;
};

export type DependentStatusInput = MembershipBadgeInput & {
  outstandingRequiredConsent?: boolean;
  medicalComplete?: boolean | null;
  includeMedical?: boolean;
};

export type DependentStatusBadges = {
  membershipLabel: "Trialist" | "Pending approval" | "Registered / Active" | "Expired trialist";
  consentIncomplete: boolean;
  medicalIncomplete: boolean;
  labels: string[];
};

function trialHasExpired(trialExpiresAt: string | Date | null | undefined, now: Date): boolean {
  if (!trialExpiresAt) return false;
  const expires = trialExpiresAt instanceof Date ? trialExpiresAt : new Date(trialExpiresAt);
  return !Number.isNaN(expires.getTime()) && expires.getTime() <= now.getTime();
}

export function membershipStatusLabel(input: MembershipBadgeInput): DependentStatusBadges["membershipLabel"] {
  const now = input.now ?? new Date();
  if (input.membershipStatus === "full_member" || input.membershipStatus === "registered") {
    return "Registered / Active";
  }
  if (input.membershipStatus === "expired_trialist" || trialHasExpired(input.trialExpiresAt, now)) {
    return "Expired trialist";
  }
  if (input.ready || input.registrationStatus === "ready") {
    return "Pending approval";
  }
  return "Trialist";
}

export function isMedicalDetailsComplete(player: {
  doctorName?: string | null;
  additionalInformation?: string | null;
  additionalRequirements?: string | null;
}): boolean {
  const doctorName = player.doctorName?.trim();
  const notes = player.additionalInformation?.trim() || player.additionalRequirements?.trim();
  return Boolean(doctorName && notes);
}

export function dependentStatusBadges(input: DependentStatusInput): DependentStatusBadges {
  const membershipLabel = membershipStatusLabel(input);
  const consentIncomplete = Boolean(input.outstandingRequiredConsent);
  const medicalIncomplete = input.includeMedical === false ? false : input.medicalComplete === false;
  const labels: string[] = [membershipLabel];
  if (consentIncomplete) labels.push("Consent incomplete");
  if (medicalIncomplete) labels.push("Medical incomplete");
  return { membershipLabel, consentIncomplete, medicalIncomplete, labels };
}
