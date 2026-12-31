import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createServer } from "node:http";

process.env.DATABASE_URL ||= "postgresql://postgres:postgres@localhost:5432/teamhub";
process.env.SESSION_SECRET ||= "test-session-secret";
process.env.NODE_ENV = "test";

const { registerKitShopRoutes } = await import("./kitShopRoutes.ts");

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  registerKitShopRoutes(app);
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

test("unauthenticated kit catalogue, basket and order requests are rejected", async () => {
  await withServer(async (baseUrl) => {
    const paths = [
      "/api/kit/catalogue?playerId=player_x",
      "/api/kit/basket?playerId=player_x",
      "/api/kit/orders",
      "/api/kit/staff/orders?clubId=club_x",
      "/api/kit/staff/supplier-export?clubId=club_x",
    ];
    for (const path of paths) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 401, path);
      const body = await response.json() as { error?: string };
      assert.equal(body.error, "Unauthorized");
    }
    const created = await fetch(`${baseUrl}/api/kit/catalogue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clubId: "club_x", name: "Shirt", pricePence: 2450 }),
    });
    assert.equal(created.status, 401);
  });
});
