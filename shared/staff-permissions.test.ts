import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ASSIGNABLE_STAFF_ROLES,
  MEDICAL_PLAYER_FIELDS,
  CONTACT_PLAYER_FIELDS,
  canAssignStaffRoles,
  canExportWelfare,
  canSendClubMessageAudience,
  canViewMedicalFields,
  minimisePlayerFields,
  permissionsForRoles,
  staffRoleLabel,
} from "./staff-permissions.ts";

const medicalPlayer = {
  id: "player_ava",
  name: "Ava Cole",
  teamId: "team_u10",
  dateOfBirth: "2016-04-12",
  streetAddress1: "14 Hidden Lane",
  postCode: "BR1 1AA",
  doctorName: "Dr Hidden Asthma",
  doctorPhone: "07700900999",
  additionalInformation: "Use inhaler before matches",
  emergencyContacts: [{ firstName: "Sam", lastName: "Cole", mobilePhone: "07700900123" }],
};

test("the shared matrix keeps medical fields with welfare officer, club manager and admin", () => {
  assert.equal(canViewMedicalFields(["welfareOfficer"]), true);
  assert.equal(canViewMedicalFields(["clubManager"]), true);
  assert.equal(canViewMedicalFields(["admin"]), true);
  assert.equal(canViewMedicalFields(["secretary"]), false);
  assert.equal(canViewMedicalFields(["coach"]), false);
  assert.equal(canViewMedicalFields(["headCoach"]), false);
  assert.equal(canViewMedicalFields(["director"]), false);
  assert.equal(canViewMedicalFields(["finance"]), false);
  assert.equal(canViewMedicalFields(["parent"]), false);
});

test("welfare exports are limited to welfare officers, club managers and admins", () => {
  assert.equal(canExportWelfare(["welfareOfficer"]), true);
  assert.equal(canExportWelfare(["clubManager"]), true);
  assert.equal(canExportWelfare(["secretary"]), false);
  assert.equal(canExportWelfare(["director"]), false);
  assert.equal(canExportWelfare(["finance"]), false);
  assert.equal(canExportWelfare(["coach"]), false);
});

test("only club managers and club-scoped admins can assign staff roles", () => {
  assert.equal(canAssignStaffRoles(["clubManager"]), true);
  assert.equal(canAssignStaffRoles(["admin"]), true);
  assert.equal(canAssignStaffRoles(["secretary"]), false);
  assert.equal(canAssignStaffRoles(["director"]), false);
  assert.equal(canAssignStaffRoles(["coach"]), false);
  assert.deepEqual([...ASSIGNABLE_STAFF_ROLES], [
    "coach",
    "headCoach",
    "secretary",
    "welfareOfficer",
    "director",
    "finance",
  ]);
});

test("secretary registration access omits medical keys rather than blanking them", () => {
  const visible = minimisePlayerFields(medicalPlayer, ["secretary"]);
  assert.equal(visible.name, "Ava Cole");
  assert.equal(visible.streetAddress1, "14 Hidden Lane");
  for (const field of MEDICAL_PLAYER_FIELDS) {
    assert.equal(Object.hasOwn(visible, field), false, `${field} must be absent for a secretary`);
  }
});

test("a coach keeps emergency contacts for an assigned team and does not receive doctor details", () => {
  const visible = minimisePlayerFields(medicalPlayer, ["coach"]);
  assert.deepEqual(visible.emergencyContacts, medicalPlayer.emergencyContacts);
  assert.equal(Object.hasOwn(visible, "doctorName"), false);
  assert.equal(Object.hasOwn(visible, "additionalInformation"), false);
});

test("a director sees squad identity without contact or medical fields", () => {
  const visible = minimisePlayerFields(medicalPlayer, ["director"]);
  assert.equal(visible.name, "Ava Cole");
  for (const field of [...MEDICAL_PLAYER_FIELDS, ...CONTACT_PLAYER_FIELDS]) {
    assert.equal(Object.hasOwn(visible, field), false, `${field} must be absent for a director`);
  }
});

test("a welfare officer receives medical and contact fields", () => {
  const visible = minimisePlayerFields(medicalPlayer, ["welfareOfficer"]);
  assert.equal(visible.doctorName, "Dr Hidden Asthma");
  assert.equal(visible.streetAddress1, "14 Hidden Lane");
  assert.deepEqual(visible.emergencyContacts, medicalPlayer.emergencyContacts);
});

test("staff messaging audiences follow the shared permission matrix", () => {
  assert.equal(canSendClubMessageAudience(["secretary"], "club"), true);
  assert.equal(canSendClubMessageAudience(["secretary"], "package"), true);
  assert.equal(canSendClubMessageAudience(["headCoach"], "teams"), true);
  assert.equal(canSendClubMessageAudience(["headCoach"], "children"), true);
  assert.equal(canSendClubMessageAudience(["headCoach"], "club"), false);
  assert.equal(canSendClubMessageAudience(["welfareOfficer"], "children"), true);
  assert.equal(canSendClubMessageAudience(["welfareOfficer"], "package"), false);
  assert.equal(canSendClubMessageAudience(["director"], "club"), true);
  assert.equal(canSendClubMessageAudience(["director"], "children"), false);
  assert.equal(canSendClubMessageAudience(["finance"], "package"), true);
  assert.equal(canSendClubMessageAudience(["finance"], "club"), false);
  assert.equal(canSendClubMessageAudience(["coach"], "teams"), true);
  assert.equal(canSendClubMessageAudience(["coach"], "club"), false);
  assert.equal(canSendClubMessageAudience(["parent"], "teams"), false);
  assert.equal(canSendClubMessageAudience(["clubManager"], "package"), true);
});

test("finance staff cannot open registration medical records through the matrix", () => {
  const permissions = permissionsForRoles(["finance"]);
  assert.equal(permissions.has("fees.view"), true);
  assert.equal(permissions.has("medical.view"), false);
  assert.equal(permissions.has("registrations.view"), false);
  assert.equal(staffRoleLabel("welfareOfficer"), "Welfare officer");
  assert.equal(staffRoleLabel("headCoach"), "Head coach");
});
