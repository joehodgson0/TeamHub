import { canViewMedicalFields } from '@shared/staff-permissions';

export type MedicalFormValues = {
  doctorName: string;
  doctorPhone: string;
  doctorAddress: string;
  additionalRequirements: string;
  declaredLearningDisability: string;
  additionalInformation: string;
  emergencyFirstName: string;
  emergencyLastName: string;
  emergencyPhone: string;
  emergencyHomePhone: string;
  emergencyEmail: string;
};

export type MedicalFormErrors = Partial<Record<keyof MedicalFormValues, string>>;

type PlayerMedicalSource = {
  doctorName?: string | null;
  doctorPhone?: string | null;
  doctorAddress?: string | null;
  additionalRequirements?: string | null;
  declaredLearningDisability?: string | null;
  additionalInformation?: string | null;
  emergencyContacts?: Array<{
    firstName?: string | null;
    lastName?: string | null;
    mobilePhone?: string | null;
    homePhone?: string | null;
    email?: string | null;
  }> | null;
};

function text(value: string | null | undefined): string {
  return value ?? '';
}

export function mapPlayerToMedicalForm(player: PlayerMedicalSource | null | undefined): MedicalFormValues {
  const contact = player?.emergencyContacts?.[0] || {};
  return {
    doctorName: text(player?.doctorName),
    doctorPhone: text(player?.doctorPhone),
    doctorAddress: text(player?.doctorAddress),
    additionalRequirements: text(player?.additionalRequirements),
    declaredLearningDisability: text(player?.declaredLearningDisability),
    additionalInformation: text(player?.additionalInformation),
    emergencyFirstName: text(contact.firstName),
    emergencyLastName: text(contact.lastName),
    emergencyPhone: text(contact.mobilePhone),
    emergencyHomePhone: text(contact.homePhone),
    emergencyEmail: text(contact.email),
  };
}

export function buildMedicalDraftPayload(form: MedicalFormValues) {
  return {
    doctorName: form.doctorName.trim(),
    doctorPhone: form.doctorPhone.trim(),
    doctorAddress: form.doctorAddress.trim(),
    additionalRequirements: form.additionalRequirements.trim(),
    declaredLearningDisability: form.declaredLearningDisability.trim(),
    additionalInformation: form.additionalInformation.trim(),
    emergencyContacts: [{
      firstName: form.emergencyFirstName.trim(),
      lastName: form.emergencyLastName.trim(),
      mobilePhone: form.emergencyPhone.trim(),
      homePhone: form.emergencyHomePhone.trim(),
      email: form.emergencyEmail.trim(),
    }],
  };
}

export function validateMedicalForm(form: MedicalFormValues): MedicalFormErrors {
  const errors: MedicalFormErrors = {};
  if (!form.emergencyFirstName.trim()) errors.emergencyFirstName = 'Emergency contact first name is required';
  if (!form.emergencyLastName.trim()) errors.emergencyLastName = 'Emergency contact last name is required';
  if (!form.emergencyPhone.trim()) errors.emergencyPhone = 'Emergency contact mobile is required';
  if (form.emergencyEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.emergencyEmail.trim())) {
    errors.emergencyEmail = 'Enter a valid emergency contact email';
  }
  return errors;
}

export function canViewMedicalDetails(input: { isGuardian: boolean; roles: readonly string[] | null | undefined }): boolean {
  return input.isGuardian || canViewMedicalFields(input.roles);
}

export function canEditMedicalDetails(input: { isGuardian: boolean; roles: readonly string[] | null | undefined }): boolean {
  return input.isGuardian;
}
