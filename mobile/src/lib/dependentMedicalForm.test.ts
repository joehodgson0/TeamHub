import { describe, expect, it } from '@jest/globals';
import {
  buildMedicalDraftPayload,
  canEditMedicalDetails,
  canViewMedicalDetails,
  mapPlayerToMedicalForm,
  validateMedicalForm,
} from './dependentMedicalForm';

const player = {
  doctorName: 'Dr Patel',
  doctorPhone: '02079460000',
  doctorAddress: '12 High Street',
  additionalRequirements: 'Peanut allergy',
  declaredLearningDisability: 'No',
  additionalInformation: 'Uses a blue inhaler before matches',
  emergencyContacts: [{ firstName: 'Sam', lastName: 'Cole', mobilePhone: '07700900123', homePhone: '', email: 'sam.cole@example.test' }],
};

describe('dependent medical form mapping', () => {
  it('maps the existing player medical and emergency-contact fields onto the mobile form', () => {
    expect(mapPlayerToMedicalForm(player)).toEqual({
      doctorName: 'Dr Patel',
      doctorPhone: '02079460000',
      doctorAddress: '12 High Street',
      additionalRequirements: 'Peanut allergy',
      declaredLearningDisability: 'No',
      additionalInformation: 'Uses a blue inhaler before matches',
      emergencyFirstName: 'Sam',
      emergencyLastName: 'Cole',
      emergencyPhone: '07700900123',
      emergencyHomePhone: '',
      emergencyEmail: 'sam.cole@example.test',
    });
  });

  it('builds a registration draft payload with the schema medical and emergency-contact fields', () => {
    expect(buildMedicalDraftPayload({
      doctorName: 'Dr Patel',
      doctorPhone: '02079460000',
      doctorAddress: '12 High Street',
      additionalRequirements: 'Peanut allergy',
      declaredLearningDisability: 'No',
      additionalInformation: 'Uses a blue inhaler before matches',
      emergencyFirstName: 'Sam',
      emergencyLastName: 'Cole',
      emergencyPhone: '07700900123',
      emergencyHomePhone: '',
      emergencyEmail: 'sam.cole@example.test',
    })).toEqual({
      doctorName: 'Dr Patel',
      doctorPhone: '02079460000',
      doctorAddress: '12 High Street',
      additionalRequirements: 'Peanut allergy',
      declaredLearningDisability: 'No',
      additionalInformation: 'Uses a blue inhaler before matches',
      emergencyContacts: [{
        firstName: 'Sam',
        lastName: 'Cole',
        mobilePhone: '07700900123',
        homePhone: '',
        email: 'sam.cole@example.test',
      }],
    });
  });

  it('rejects a medical save when the emergency contact mobile number is missing', () => {
    expect(validateMedicalForm({
      doctorName: 'Dr Patel',
      doctorPhone: '02079460000',
      doctorAddress: '12 High Street',
      additionalRequirements: 'Peanut allergy',
      declaredLearningDisability: 'No',
      additionalInformation: 'Uses a blue inhaler before matches',
      emergencyFirstName: 'Sam',
      emergencyLastName: 'Cole',
      emergencyPhone: '',
      emergencyHomePhone: '',
      emergencyEmail: '',
    })).toEqual({ emergencyPhone: 'Emergency contact mobile is required' });
  });
});

describe('medical field visibility', () => {
  it('lets a linked parent view and edit medical details', () => {
    expect(canViewMedicalDetails({ isGuardian: true, roles: ['parent'] })).toBe(true);
    expect(canEditMedicalDetails({ isGuardian: true, roles: ['parent'] })).toBe(true);
  });

  it('hides medical details from a coach who is not the child\'s parent', () => {
    expect(canViewMedicalDetails({ isGuardian: false, roles: ['coach'] })).toBe(false);
    expect(canEditMedicalDetails({ isGuardian: false, roles: ['coach'] })).toBe(false);
  });

  it('lets a welfare officer view medical details without granting edit rights', () => {
    expect(canViewMedicalDetails({ isGuardian: false, roles: ['welfareOfficer'] })).toBe(true);
    expect(canEditMedicalDetails({ isGuardian: false, roles: ['welfareOfficer'] })).toBe(false);
  });
});
