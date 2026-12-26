import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { areMockPaymentsEnabled } from "./paymentEnvironment.ts";

const originalEnv = {
  NODE_ENV: process.env.NODE_ENV,
  REPLIT_DEPLOYMENT_ID: process.env.REPLIT_DEPLOYMENT_ID,
  REPLIT_DEPLOYMENT_ENVIRONMENT: process.env.REPLIT_DEPLOYMENT_ENVIRONMENT,
  WEB_REPL_RENEWAL: process.env.WEB_REPL_RENEWAL,
};

afterEach(() => {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function clearPublishedDeploymentFlags() {
  delete process.env.REPLIT_DEPLOYMENT_ID;
  delete process.env.REPLIT_DEPLOYMENT_ENVIRONMENT;
  delete process.env.WEB_REPL_RENEWAL;
}

test("mock payments stay enabled in explicit development mode", () => {
  clearPublishedDeploymentFlags();
  process.env.NODE_ENV = "development";
  assert.equal(areMockPaymentsEnabled(), true);
});

test("mock payments stay enabled in explicit test mode", () => {
  clearPublishedDeploymentFlags();
  process.env.NODE_ENV = "test";
  assert.equal(areMockPaymentsEnabled(), true);
});

test("mock payments are disabled in production even when Replit publish flags are absent", () => {
  clearPublishedDeploymentFlags();
  process.env.NODE_ENV = "production";
  assert.equal(areMockPaymentsEnabled(), false);
});

test("mock payments are disabled when NODE_ENV is unset", () => {
  clearPublishedDeploymentFlags();
  delete process.env.NODE_ENV;
  assert.equal(areMockPaymentsEnabled(), false);
});

test("mock payments stay disabled on a published deployment even in development", () => {
  clearPublishedDeploymentFlags();
  process.env.NODE_ENV = "development";
  process.env.REPLIT_DEPLOYMENT_ID = "deployment-test";
  assert.equal(areMockPaymentsEnabled(), false);
});
