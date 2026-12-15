import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPublicBrandResponse,
  publicBrandHttpResult,
  publicBrandResponseSchema,
  resolvePublicBrand,
  responseContainsPrivateMaterial,
} from "./brand.ts";

const privateClub = {
  clubId: "club_other_private",
  name: "Another Club",
  medicalNotes: "asthma-secret-note",
  dateOfBirth: "2014-04-02",
  address: "12 Private Road",
  emergencyContact: "Parent 07700900123",
  email: "parent@example.com",
  phone: "07700900111",
  players: [{ id: "player_1", name: "Child Name" }],
  fees: [{ id: "fee_1", amount: 25000 }],
  payments: [{ id: "pay_1", amount: 25000 }],
  guardians: [{ email: "guardian@example.com" }],
  password: "not-a-real-password",
};

test("resolves TiDI and TeamHub from the calling site, not from a club id", () => {
  assert.equal(
    resolvePublicBrand({ origin: "https://www.tidisportsacademy.co.uk", host: "api.teamhubuk.net" }),
    "tidi",
  );
  assert.equal(
    resolvePublicBrand({ origin: "https://www.teamhubuk.net", brandHeader: "tidi" }),
    "teamhub",
  );
  assert.equal(resolvePublicBrand({ host: "localhost:5174" }), "tidi");
  assert.equal(resolvePublicBrand({ host: "localhost:5000" }), "teamhub");
  assert.equal(resolvePublicBrand({ brandHeader: "tidi" }), "tidi");
  assert.equal(resolvePublicBrand({}), "teamhub");
});

test("brand response stays presentation-only when a private club payload is supplied", () => {
  const response = buildPublicBrandResponse({
    origin: "https://tidisportsacademy.co.uk",
    brandHeader: "tidi",
    untrusted: privateClub,
  });

  assert.equal(response.id, "tidi");
  assert.deepEqual(response.clubs, []);
  assert.equal(response.privateRecords, "not-included");
  assert.equal(response.access, "presentation-only");
  assert.equal(responseContainsPrivateMaterial(response, "asthma-secret-note"), false);
  assert.equal(responseContainsPrivateMaterial(response, "club_other_private"), false);
  assert.equal(responseContainsPrivateMaterial(response, "Child Name"), false);
  assert.equal(JSON.stringify(response).includes("25000"), false);
});

test("a TeamHub caller cannot retrieve another club by asking for the TiDI brand", () => {
  const result = publicBrandHttpResult({
    origin: "https://teamhubuk.net",
    brandHeader: "tidi",
    query: { clubId: "club_other_private", medicalNotes: privateClub.medicalNotes },
  });

  assert.equal(result.status, 200);
  assert.equal(result.body && "id" in result.body && result.body.id, "teamhub");
  assert.equal(responseContainsPrivateMaterial(result.body, "asthma-secret-note"), false);
  assert.equal(responseContainsPrivateMaterial(result.body, "club_other_private"), false);
});

test("TiDI brand detection still drops a requested club id", () => {
  const result = publicBrandHttpResult({
    origin: "http://127.0.0.1:5174",
    query: { clubId: "club_rgb_private", medicalNotes: "asthma-secret-note", players: privateClub.players },
  });

  assert.equal(result.status, 200);
  if (!("id" in result.body)) assert.fail("expected a brand profile");
  assert.equal(result.body.id, "tidi");
  assert.deepEqual(result.body.clubs, []);
  assert.equal(responseContainsPrivateMaterial(result.body, "club_rgb_private"), false);
  assert.equal(responseContainsPrivateMaterial(result.body, "asthma-secret-note"), false);
});

test("rejects a club id that is not a short string and does not echo it", () => {
  const secret = "asthma-secret-note-in-a-very-long-club-id-value-that-must-not-be-returned-to-the-caller";
  const result = publicBrandHttpResult({
    origin: "https://www.tidisportsacademy.co.uk",
    query: { clubId: secret },
  });

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "Invalid brand request" });
  assert.equal(JSON.stringify(result.body).includes("asthma"), false);
});

test("the public brand contract rejects private fields", () => {
  const valid = buildPublicBrandResponse({ origin: "https://www.tidisportsacademy.co.uk" });
  const leaked = publicBrandResponseSchema.safeParse({ ...valid, medicalNotes: "asthma-secret-note" });
  assert.equal(leaked.success, false);
});
