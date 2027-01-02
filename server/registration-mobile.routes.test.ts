import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { randomUUID } from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import bcrypt from "bcryptjs";
import { createServer } from "node:http";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";
process.env.NODE_ENV = "test";

const { db } = await import("./db.ts");
const { clubs, players, teams, users } = await import("@shared/schema");
const { registerRoutes } = await import("./routes.ts");
const { createClubPolicy } = await import("./services/consentService.ts");
const { startPlayerRegistration } = await import("./services/registrationService.ts");

const password = "DemoPass123!";
const ids = {
  clubA: `club_${randomUUID()}`,
  clubB: `club_${randomUUID()}`,
  teamA: `team_${randomUUID()}`,
  teamB: `team_${randomUUID()}`,
  parentA: `user_${randomUUID()}`,
  parentB: `user_${randomUUID()}`,
  coachA: `user_${randomUUID()}`,
  managerA: `user_${randomUUID()}`,
};

let childA = "";
let childB = "";
let requiredPolicyId = "";
let baseUrl = "";
let closeServer: (() => Promise<void>) | undefined;

async function insertUser(id: string, email: string, roles: string[], clubId: string, teamIds: string[] = []) {
  await db.insert(users).values({
    id,
    email,
    password: await bcrypt.hash(password, 4),
    firstName: email.split("@")[0],
    lastName: "Test",
    roles: roles as any,
    clubId,
    activeClubId: clubId,
    teamIds,
  });
}

async function login(email: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "com.myapp.mobile",
    },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200, `login failed for ${email}`);
  const cookies = response.headers.getSetCookie?.() ?? [];
  const sessionCookie = cookies.find((cookie) => cookie.startsWith("session=")) || response.headers.get("set-cookie");
  assert.ok(sessionCookie, "login should set a session cookie");
  const cookie = sessionCookie.split(";")[0];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const session = await fetch(`${baseUrl}/api/auth/user-session`, {
      headers: { Cookie: cookie, "X-Requested-With": "com.myapp.mobile" },
    });
    if (session.status === 200) return cookie;
    await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
  }
  assert.fail(`session was not established for ${email}`);
}

describe("mobile registration, consent and medical routes", { concurrency: 1 }, () => {

async function api(cookie: string | null, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("X-Requested-With", "com.myapp.mobile");
  if (cookie) headers.set("Cookie", cookie);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(`${baseUrl}${path}`, { ...init, headers });
}

before(async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const teamACode = `TA${suffix}`;
  const teamBCode = `TB${suffix}`;
  await db.insert(clubs).values([
    { id: ids.clubA, name: "Club A", code: `CA${suffix}` },
    { id: ids.clubB, name: "Club B", code: `CB${suffix}` },
  ]);
  await db.insert(teams).values([
    { id: ids.teamA, name: "Team A", ageGroup: "U10", code: teamACode, clubId: ids.clubA, playerIds: [] },
    { id: ids.teamB, name: "Team B", ageGroup: "U11", code: teamBCode, clubId: ids.clubB, playerIds: [] },
  ]);
  await insertUser(ids.parentA, `parent-a-${ids.parentA}@example.test`, ["parent"], ids.clubA);
  await insertUser(ids.parentB, `parent-b-${ids.parentB}@example.test`, ["parent"], ids.clubB);
  await insertUser(ids.coachA, `coach-a-${ids.coachA}@example.test`, ["coach"], ids.clubA, [ids.teamA]);
  await insertUser(ids.managerA, `manager-a-${ids.managerA}@example.test`, ["clubManager"], ids.clubA);

  const registeredA = await startPlayerRegistration({
    parentUserId: ids.parentA,
    name: "Ava Cole",
    dateOfBirth: new Date("2016-04-12"),
    teamCode: teamACode,
  });
  const registeredB = await startPlayerRegistration({
    parentUserId: ids.parentB,
    name: "Ben Shaw",
    dateOfBirth: new Date("2015-03-10"),
    teamCode: teamBCode,
  });
  childA = registeredA.player.id;
  childB = registeredB.player.id;

  const required = await createClubPolicy({
    clubId: ids.clubA,
    actorUserId: ids.managerA,
    title: "Medical treatment consent",
    body: "I consent to emergency medical treatment.",
    required: true,
  });
  requiredPolicyId = required.policy.id;

  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());
  await registerRoutes(app);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Server did not bind");
  baseUrl = `http://127.0.0.1:${address.port}`;
  closeServer = () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

after(async () => {
  await closeServer?.();
});

test("unauthenticated registration, consent and medical requests are rejected", async () => {
  const mine = await api(null, "/api/registrations/mine");
  const detail = await api(null, `/api/registrations/${childA}`);
  const draft = await api(null, `/api/registrations/${childA}/draft`, {
    method: "PUT",
    body: JSON.stringify({ doctorName: "Dr Patel" }),
  });
  const consent = await api(null, `/api/players/${childA}/consent`);
  const sign = await api(null, `/api/players/${childA}/consent`, {
    method: "POST",
    body: JSON.stringify({ policyId: requiredPolicyId, response: "accepted" }),
  });

  assert.equal(mine.status, 401);
  assert.equal(detail.status, 401);
  assert.equal(draft.status, 401);
  assert.equal(consent.status, 401);
  assert.equal(sign.status, 401);
});

test("a parent cannot read or update another family's registration, consent or medical details", async () => {
  const cookie = await login(`parent-b-${ids.parentB}@example.test`);
  const detail = await api(cookie, `/api/registrations/${childA}`);
  const draft = await api(cookie, `/api/registrations/${childA}/draft`, {
    method: "PUT",
    body: JSON.stringify({ doctorName: "Dr Other", additionalInformation: "Should not save" }),
  });
  const consent = await api(cookie, `/api/players/${childA}/consent`);
  const sign = await api(cookie, `/api/players/${childA}/consent`, {
    method: "POST",
    body: JSON.stringify({ policyId: requiredPolicyId, response: "accepted" }),
  });

  assert.equal(detail.status, 403);
  assert.equal(draft.status, 403);
  assert.equal(consent.status, 403);
  assert.equal(sign.status, 403);

  const [player] = await db.select().from(players).where(eq(players.id, childA));
  assert.equal(player.doctorName, null);
  assert.equal(player.additionalInformation, null);
});

test("a linked parent can update medical details and the saved values are returned on the next fetch", async () => {
  const cookie = await login(`parent-a-${ids.parentA}@example.test`);
  const save = await api(cookie, `/api/registrations/${childA}/draft`, {
    method: "PUT",
    body: JSON.stringify({
      doctorName: "Dr Patel",
      doctorPhone: "02079460000",
      doctorAddress: "12 High Street",
      additionalRequirements: "Peanut allergy",
      additionalInformation: "Uses a blue inhaler before matches",
      emergencyContacts: [{ firstName: "Sam", lastName: "Cole", mobilePhone: "07700900123" }],
    }),
  });
  assert.equal(save.status, 200);

  const detail = await api(cookie, `/api/registrations/${childA}`);
  const body = await detail.json() as { player: Record<string, unknown> };
  assert.equal(detail.status, 200);
  assert.equal(body.player.doctorName, "Dr Patel");
  assert.equal(body.player.doctorPhone, "02079460000");
  assert.equal(body.player.additionalRequirements, "Peanut allergy");
  assert.equal(body.player.additionalInformation, "Uses a blue inhaler before matches");
});

test("medical draft updates reject a non-string doctor name and an invalid emergency-contact email", async () => {
  const cookie = await login(`parent-a-${ids.parentA}@example.test`);
  const invalidDoctor = await api(cookie, `/api/registrations/${childA}/draft`, {
    method: "PUT",
    body: JSON.stringify({ doctorName: { value: "Dr Patel" } }),
  });
  const invalidEmail = await api(cookie, `/api/registrations/${childA}/draft`, {
    method: "PUT",
    body: JSON.stringify({
      emergencyContacts: [{ firstName: "Sam", lastName: "Cole", mobilePhone: "07700900123", email: "not-an-email" }],
    }),
  });

  assert.equal(invalidDoctor.status, 400);
  assert.equal(invalidEmail.status, 400);

  const [player] = await db.select().from(players).where(eq(players.id, childA));
  assert.equal(player.doctorName, "Dr Patel");
});

test("signing a required policy records the guardian, version and accepted response", async () => {
  const cookie = await login(`parent-a-${ids.parentA}@example.test`);
  const sign = await api(cookie, `/api/players/${childA}/consent`, {
    method: "POST",
    body: JSON.stringify({ policyId: requiredPolicyId, response: "accepted" }),
  });
  const signed = await sign.json() as { success: boolean; response: { guardianUserId: string; version: number; response: string; policyId: string } };
  assert.equal(sign.status, 200);
  assert.equal(signed.response.guardianUserId, ids.parentA);
  assert.equal(signed.response.version, 1);
  assert.equal(signed.response.response, "accepted");
  assert.equal(signed.response.policyId, requiredPolicyId);

  const history = await api(cookie, `/api/players/${childA}/consent`);
  const historyBody = await history.json() as { responses: Array<{ policyId: string; guardianUserId: string; version: number; response: string }> };
  assert.equal(history.status, 200);
  assert.equal(
    historyBody.responses.some((row) =>
      row.policyId === requiredPolicyId
      && row.guardianUserId === ids.parentA
      && row.version === 1
      && row.response === "accepted"
    ),
    true,
  );
});

test("an assigned coach can view registration status but cannot read medical fields or save medical updates", async () => {
  const cookie = await login(`coach-a-${ids.coachA}@example.test`);
  const detail = await api(cookie, `/api/registrations/${childA}`);
  const body = await detail.json() as { success: boolean; player: Record<string, unknown>; registration: { membershipStatus: string } };
  assert.equal(detail.status, 200);
  assert.equal(body.registration.membershipStatus, "trialist");
  assert.equal("doctorName" in body.player, false);
  assert.equal("doctorPhone" in body.player, false);
  assert.equal("doctorAddress" in body.player, false);
  assert.equal("additionalRequirements" in body.player, false);
  assert.equal("additionalInformation" in body.player, false);
  assert.equal("declaredLearningDisability" in body.player, false);
  assert.equal("consentMedical" in body.player, false);

  const draft = await api(cookie, `/api/registrations/${childA}/draft`, {
    method: "PUT",
    body: JSON.stringify({ doctorName: "Dr Coach Override" }),
  });
  assert.equal(draft.status, 403);

  const [player] = await db.select().from(players).where(eq(players.id, childA));
  assert.equal(player.doctorName, "Dr Patel");
});

test("a parent dashboard includes medical completeness for their own child", async () => {
  const cookie = await login(`parent-a-${ids.parentA}@example.test`);
  const mine = await api(cookie, "/api/registrations/mine");
  const body = await mine.json() as { registrations: Array<{ playerId: string; medicalComplete?: boolean; membershipStatus: string }> };
  assert.equal(mine.status, 200);
  const row = body.registrations.find((entry) => entry.playerId === childA);
  assert.ok(row);
  assert.equal(row?.membershipStatus, "trialist");
  assert.equal(row?.medicalComplete, true);
});

});
