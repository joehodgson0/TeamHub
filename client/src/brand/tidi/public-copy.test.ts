import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const tidiDir = dirname(fileURLToPath(import.meta.url));
const publicSources = ["pages.tsx", "content.ts", "features-page.tsx", "features-content.ts", "features-accordion.ts"].map((file) =>
  readFileSync(join(tidiDir, file), "utf8"),
);

test("public TiDI pages do not expose internal TODO, Squarespace, or developer notes", () => {
  for (const source of publicSources) {
    assert.equal(source.includes("TODO"), false);
    assert.equal(/squarespace/i.test(source), false);
    assert.equal(/\bJoe\b/.test(source), false);
    assert.equal(source.includes("Nothing was sent"), false);
    assert.equal(source.includes("signed-in fees flow"), false);
  }
});

test("the public Contact page presents a coming-soon state instead of a submit action", () => {
  const pages = publicSources[0];
  assert.match(pages, /Online enquiries will open shortly/);
  assert.match(pages, /Coming soon/);
  assert.equal(pages.includes('type="submit"'), false);
});
