import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { featureGuides } from "./features-content.ts";

const tidiDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(tidiDir, "../../../..");

function read(relativePath: string) {
  return readFileSync(join(repoRoot, relativePath), "utf8");
}

test("the TiDI features guide lists the ten built club-platform features", () => {
  assert.equal(featureGuides.length, 10);
  assert.deepEqual(
    featureGuides.map((feature) => feature.id),
    [
      "registration",
      "memberships",
      "kit-shop",
      "squad-numbers",
      "calendar",
      "messages",
      "match-results",
      "staff-roles",
      "admin-dashboard",
      "policies",
    ],
  );
  for (const feature of featureGuides) {
    assert.ok(feature.description.split(/(?<=\.)\s+/).filter(Boolean).length >= 2);
    assert.ok(feature.steps.length >= 2 && feature.steps.length <= 4);
    assert.ok(feature.roles.length > 0);
    assert.match(feature.videoSrc, /^\/features\/.+\.mp4$/);
    assert.match(feature.posterSrc, /^\/features\/.+\.jpg$/);
  }
});

test("an unauthenticated visitor can open /features on the TiDI website", () => {
  const router = read("client/src/brand/tidi/TidiRouter.tsx");
  const pages = read("client/src/brand/tidi/pages.tsx");
  const featuresPage = read("client/src/brand/tidi/features-page.tsx");

  assert.match(router, /path="\/features" component=\{FeaturesPage\}/);
  assert.match(router, /"\/features"/);
  assert.match(pages, /href: "\/features", label: "Features"/);
  assert.match(featuresPage, /<video[\s\S]*controls[\s\S]*preload="none"[\s\S]*poster=\{feature\.posterSrc\}/);
  assert.match(featuresPage, /Register/);
  assert.match(featuresPage, /Sign in/);
});

test("the TeamHub website build does not publish the TiDI features guide", () => {
  const app = read("client/src/App.tsx");
  const teamhubEnv = read(".env.teamhub");

  assert.equal(app.includes("FeaturesPage"), false);
  assert.equal(app.includes('path="/features"'), false);
  assert.match(app, /import\.meta\.env\.VITE_BRAND === "tidi"/);
  assert.match(teamhubEnv, /VITE_BRAND=teamhub/);
});
