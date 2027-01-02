import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createServer } from "node:http";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";
process.env.NODE_ENV = "test";

const { registerPushNotificationRoutes } = await import("./pushNotificationRoutes.ts");

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  registerPushNotificationRoutes(app);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Server did not bind");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("unauthenticated push token and preference requests are rejected", async () => {
  await withServer(async (baseUrl) => {
    const register = await fetch(`${baseUrl}/api/push/tokens`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: "device-phone-1",
        expoPushToken: "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]",
        platform: "ios",
      }),
    });
    const unregister = await fetch(`${baseUrl}/api/push/tokens`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "device-phone-1" }),
    });
    const prefs = await fetch(`${baseUrl}/api/push/preferences`);
    const updatePrefs = await fetch(`${baseUrl}/api/push/preferences`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ muteGeneral: true }),
    });

    assert.equal(register.status, 401);
    assert.equal(unregister.status, 401);
    assert.equal(prefs.status, 401);
    assert.equal(updatePrefs.status, 401);
    assert.deepEqual(await register.json(), { success: false, error: "Unauthorized" });
  });
});
