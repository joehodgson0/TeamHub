import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Request } from "express";
import {
  getWebsiteOriginFromRequest,
  isAllowedWebsiteOrigin,
} from "./websiteOrigins";

const originalNodeEnv = process.env.NODE_ENV;
const originalAuthOrigins = process.env.AUTH_WEBSITE_ORIGINS;

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalAuthOrigins === undefined) delete process.env.AUTH_WEBSITE_ORIGINS;
  else process.env.AUTH_WEBSITE_ORIGINS = originalAuthOrigins;
});

function fakeRequest(headers: Record<string, string>, protocol = "https"): Request {
  return {
    protocol,
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
}

test("allows the known production TeamHub and TiDI website origins", () => {
  process.env.NODE_ENV = "production";

  assert.equal(isAllowedWebsiteOrigin("https://teamhubuk.net"), true);
  assert.equal(isAllowedWebsiteOrigin("https://tidisportsacademy.co.uk"), true);
  assert.equal(isAllowedWebsiteOrigin("https://untrusted.example"), false);
});

test("allows an explicitly configured website origin", () => {
  process.env.NODE_ENV = "production";
  process.env.AUTH_WEBSITE_ORIGINS = "https://teamhub-preview.example";

  assert.equal(isAllowedWebsiteOrigin("https://teamhub-preview.example"), true);
});

test("resolves the browser site origin from the trusted proxy headers", () => {
  process.env.NODE_ENV = "production";

  const req = fakeRequest({
    "x-forwarded-host": "www.tidisportsacademy.co.uk",
    "x-forwarded-proto": "https",
    host: "shared-api.replit.app",
  });

  assert.equal(getWebsiteOriginFromRequest(req), "https://www.tidisportsacademy.co.uk");
});

test("rejects an untrusted origin even if supplied by a forwarded header", () => {
  process.env.NODE_ENV = "production";

  const req = fakeRequest({
    "x-forwarded-host": "attacker.example",
    "x-forwarded-proto": "https",
    host: "shared-api.replit.app",
  });

  assert.equal(getWebsiteOriginFromRequest(req), null);
});
