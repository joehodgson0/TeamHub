import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createServer } from "node:http";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";

const { registerLegacyPostRoutes } = await import("./legacyPostRoutes.ts");

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.session = {};
    next();
  });
  registerLegacyPostRoutes(app);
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

test("unauthenticated legacy post reads and writes are rejected", async () => {
  await withServer(async (baseUrl) => {
    const list = await fetch(`${baseUrl}/api/posts`);
    const sessionList = await fetch(`${baseUrl}/api/posts-session`);
    const create = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "announcement",
        title: "Hello",
        content: "Should not create",
        scope: "team",
        teamId: "team_x",
      }),
    });
    const update = await fetch(`${baseUrl}/api/posts/post_x`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Changed" }),
    });
    const remove = await fetch(`${baseUrl}/api/posts/post_x`, { method: "DELETE" });

    assert.equal(list.status, 401);
    assert.equal(sessionList.status, 401);
    assert.equal(create.status, 401);
    assert.equal(update.status, 401);
    assert.equal(remove.status, 401);
  });
});

test("legacy post updates and deletes return a clear error because messages are one-way", async () => {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.session = { userId: "user_compat" };
    next();
  });
  registerLegacyPostRoutes(app);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Server did not bind");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    const update = await fetch(`${baseUrl}/api/posts/post_x`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Changed" }),
    });
    const remove = await fetch(`${baseUrl}/api/posts/post_x`, { method: "DELETE" });
    assert.equal(update.status, 409);
    assert.equal(remove.status, 409);
    const updateBody = await update.json();
    const removeBody = await remove.json();
    assert.equal(updateBody.success, false);
    assert.match(String(updateBody.error), /Messages/);
    assert.equal(removeBody.success, false);
    assert.match(String(removeBody.error), /Messages/);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
