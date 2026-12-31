import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APP_ROLES,
  ASSIGNABLE_STAFF_ROLES,
  CLUB_MEMBERSHIP_ROLES,
  MEDICAL_PLAYER_FIELDS,
  CONTACT_PLAYER_FIELDS,
  canAssignStaffRoles,
  canExportWelfare,
  canSendClubMessageAudience,
  canViewMedicalFields,
  hasPermission,
  clubWideStaffRoles,
  isAppRole,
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

test("the remaining app roles exclude director and head coach", () => {
  assert.deepEqual([...APP_ROLES], [
    "parent",
    "coach",
    "secretary",
    "welfareOfficer",
    "clubManager",
    "finance",
    "admin",
  ]);
  assert.deepEqual([...CLUB_MEMBERSHIP_ROLES], [
    "coach",
    "parent",
    "clubManager",
    "secretary",
    "welfareOfficer",
    "finance",
  ]);
  assert.equal(isAppRole("headCoach"), false);
  assert.equal(isAppRole("director"), false);
  assert.equal(isAppRole("coach"), true);
});

test("the shared matrix keeps medical fields with welfare officer, club manager and admin", () => {
  assert.equal(canViewMedicalFields(["welfareOfficer"]), true);
  assert.equal(canViewMedicalFields(["clubManager"]), true);
  assert.equal(canViewMedicalFields(["admin"]), true);
  assert.equal(canViewMedicalFields(["secretary"]), false);
  assert.equal(canViewMedicalFields(["coach"]), false);
  assert.equal(canViewMedicalFields(["finance"]), false);
  assert.equal(canViewMedicalFields(["parent"]), false);
});

test("welfare exports are limited to welfare officers, club managers and admins", () => {
  assert.equal(canExportWelfare(["welfareOfficer"]), true);
  assert.equal(canExportWelfare(["clubManager"]), true);
  assert.equal(canExportWelfare(["secretary"]), false);
  assert.equal(canExportWelfare(["finance"]), false);
  assert.equal(canExportWelfare(["coach"]), false);
});

test("only club managers and club-scoped admins can assign staff roles", () => {
  assert.equal(canAssignStaffRoles(["clubManager"]), true);
  assert.equal(canAssignStaffRoles(["admin"]), true);
  assert.equal(canAssignStaffRoles(["secretary"]), false);
  assert.equal(canAssignStaffRoles(["coach"]), false);
  assert.deepEqual([...ASSIGNABLE_STAFF_ROLES], [
    "coach",
    "secretary",
    "welfareOfficer",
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
  assert.equal(visible.streetAddress1, "14 Hidden Lane");
  assert.equal(Object.hasOwn(visible, "doctorName"), false);
  assert.equal(Object.hasOwn(visible, "additionalInformation"), false);
});

test("a welfare officer receives medical and contact fields", () => {
  const visible = minimisePlayerFields(medicalPlayer, ["welfareOfficer"]);
  assert.equal(visible.doctorName, "Dr Hidden Asthma");
  assert.equal(visible.streetAddress1, "14 Hidden Lane");
  assert.deepEqual(visible.emergencyContacts, medicalPlayer.emergencyContacts);
});

test("staff messaging audiences follow the shared permission matrix", () => {
  assert.equal(canSendClubMessageAudience(["clubManager"], "club"), true);
  assert.equal(canSendClubMessageAudience(["clubManager"], "package"), true);
  assert.equal(canSendClubMessageAudience(["admin"], "children"), true);
  assert.equal(canSendClubMessageAudience(["secretary"], "club"), true);
  assert.equal(canSendClubMessageAudience(["secretary"], "teams"), true);
  assert.equal(canSendClubMessageAudience(["secretary"], "children"), true);
  assert.equal(canSendClubMessageAudience(["secretary"], "package"), true);
  assert.equal(canSendClubMessageAudience(["welfareOfficer"], "club"), true);
  assert.equal(canSendClubMessageAudience(["welfareOfficer"], "teams"), true);
  assert.equal(canSendClubMessageAudience(["welfareOfficer"], "children"), true);
  assert.equal(canSendClubMessageAudience(["welfareOfficer"], "package"), false);
  assert.equal(canSendClubMessageAudience(["finance"], "package"), true);
  assert.equal(canSendClubMessageAudience(["finance"], "club"), false);
  assert.equal(canSendClubMessageAudience(["coach"], "teams"), true);
  assert.equal(canSendClubMessageAudience(["coach"], "children"), true);
  assert.equal(canSendClubMessageAudience(["coach"], "club"), false);
  assert.equal(canSendClubMessageAudience(["coach"], "package"), false);
  assert.equal(canSendClubMessageAudience(["parent"], "teams"), false);
  assert.equal(canSendClubMessageAudience(["parent"], "children"), false);
});

test("coaches are team-scoped staff rather than club-wide staff", () => {
  assert.deepEqual(clubWideStaffRoles(), ["secretary", "welfareOfficer", "clubManager", "admin"]);
  assert.equal(clubWideStaffRoles().includes("coach"), false);
});

test("kit shop permissions follow the simplified staff roles", () => {
  assert.equal(hasPermission(["secretary"], "kit.catalogue.manage"), true);
  assert.equal(hasPermission(["clubManager"], "kit.catalogue.manage"), true);
  assert.equal(hasPermission(["admin"], "kit.catalogue.manage"), true);
  assert.equal(hasPermission(["finance"], "kit.catalogue.manage"), false);
  assert.equal(hasPermission(["coach"], "kit.catalogue.manage"), false);

  assert.equal(hasPermission(["secretary"], "kit.orders.manage"), true);
  assert.equal(hasPermission(["clubManager"], "kit.orders.manage"), true);
  assert.equal(hasPermission(["finance"], "kit.orders.manage"), false);

  assert.equal(hasPermission(["finance"], "kit.orders.view"), true);
  assert.equal(hasPermission(["secretary"], "kit.orders.view"), true);
  assert.equal(hasPermission(["clubManager"], "kit.orders.view"), true);
  assert.equal(hasPermission(["admin"], "kit.orders.view"), true);
  assert.equal(hasPermission(["coach"], "kit.orders.view"), false);

  assert.equal(hasPermission(["finance"], "kit.export"), true);
  assert.equal(hasPermission(["secretary"], "kit.export"), true);
  assert.equal(hasPermission(["clubManager"], "kit.export"), true);
  assert.equal(hasPermission(["admin"], "kit.export"), true);
  assert.equal(hasPermission(["welfareOfficer"], "kit.export"), false);
});

test("finance staff cannot open registration medical records through the matrix", () => {
  const permissions = permissionsForRoles(["finance"]);
  assert.equal(permissions.has("fees.view"), true);
  assert.equal(permissions.has("medical.view"), false);
  assert.equal(permissions.has("registrations.view"), false);
  assert.equal(staffRoleLabel("welfareOfficer"), "Welfare officer");
  assert.equal(staffRoleLabel("coach"), "Coach");
  for (const field of CONTACT_PLAYER_FIELDS) {
    assert.equal(typeof field, "string");
  }
});
