import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createServer } from "node:http";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { registerMessagingRoutes } = await import("./messagingRoutes.ts");

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  registerMessagingRoutes(app);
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

test("unauthenticated inbox and send requests are rejected", async () => {
  await withServer(async (baseUrl) => {
    const inbox = await fetch(`${baseUrl}/api/messages/inbox`);
    const send = await fetch(`${baseUrl}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "urgent",
        title: "Pitch closed",
        body: "Tonight is cancelled.",
        audienceType: "club",
      }),
    });
    const copied = await fetch(`${baseUrl}/api/messages/msg_copied`);

    assert.equal(inbox.status, 401);
    assert.equal(send.status, 401);
    assert.equal(copied.status, 401);
    assert.deepEqual(await inbox.json(), { success: false, error: "Unauthorized" });
  });
});
