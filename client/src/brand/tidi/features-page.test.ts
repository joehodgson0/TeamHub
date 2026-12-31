import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  collapseAllFeatureSections,
  expandAllFeatureSections,
  openFeatureSection,
  parseFeatureHash,
  toggleFeatureSection,
} from "./features-accordion.ts";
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
    assert.equal(feature.summary.includes("."), true);
    assert.equal(feature.summary.split(/(?<=\.)\s+/).filter(Boolean).length, 1);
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

test("a visitor can open and close a features accordion section", () => {
  const featuresPage = read("client/src/brand/tidi/features-page.tsx");
  let openIds = collapseAllFeatureSections();

  assert.deepEqual(openIds, []);

  openIds = toggleFeatureSection(openIds, "kit-shop");
  assert.deepEqual(openIds, ["kit-shop"]);

  openIds = toggleFeatureSection(openIds, "messages");
  assert.deepEqual(openIds, ["kit-shop", "messages"]);

  openIds = toggleFeatureSection(openIds, "kit-shop");
  assert.deepEqual(openIds, ["messages"]);

  openIds = expandAllFeatureSections();
  assert.deepEqual(openIds, featureGuides.map((feature) => feature.id));

  openIds = collapseAllFeatureSections();
  assert.deepEqual(openIds, []);

  assert.match(featuresPage, /aria-expanded=\{open\}/);
  assert.match(featuresPage, /aria-controls=\{panelId\}/);
  assert.match(featuresPage, /Expand all/);
  assert.match(featuresPage, /Collapse all/);
  assert.match(featuresPage, /toggleFeatureSection/);
});

test("a features table-of-contents link or URL anchor opens that section", () => {
  const featuresPage = read("client/src/brand/tidi/features-page.tsx");

  assert.equal(parseFeatureHash("#kit-shop"), "kit-shop");
  assert.equal(parseFeatureHash("#missing-feature"), null);
  assert.deepEqual(openFeatureSection([], "calendar"), ["calendar"]);
  assert.deepEqual(openFeatureSection(["calendar"], "calendar"), ["calendar"]);
  assert.deepEqual(openFeatureSection(["calendar"], "policies"), ["calendar", "policies"]);

  assert.match(featuresPage, /parseFeatureHash\(window\.location\.hash\)/);
  assert.match(featuresPage, /openFeatureSection\(current, id\)/);
  assert.match(featuresPage, /onTocClick/);
  assert.match(featuresPage, /href=\{`#\$\{feature\.id\}`\}/);
});

test("a features demonstration clip loads only after its section opens and pauses when closed", () => {
  const featuresPage = read("client/src/brand/tidi/features-page.tsx");

  assert.match(featuresPage, /if \(active\) setLoaded\(true\)/);
  assert.match(featuresPage, /if \(!active\) videoRef\.current\?\.pause\(\)/);
  assert.match(featuresPage, /\{loaded && <source src=\{feature\.videoSrc\} type="video\/mp4" \/>\}/);
  assert.match(featuresPage, /preload="none"/);
});

test("the public /features page opens, closes and follows an anchor in the browser", async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto("http://127.0.0.1:5174/features", { waitUntil: "networkidle" });
    const kitToggle = page.getByTestId("feature-toggle-kit-shop");
    const messagesToggle = page.getByTestId("feature-toggle-messages");

    assert.equal(await kitToggle.getAttribute("aria-expanded"), "false");
    assert.equal(await page.locator("#kit-shop-panel").getAttribute("aria-hidden"), "true");
    assert.equal(await page.locator("#kit-shop video source").count(), 0);

    await kitToggle.click();
    assert.equal(await kitToggle.getAttribute("aria-expanded"), "true");
    assert.equal(await page.locator("#kit-shop-panel").getAttribute("aria-hidden"), "false");
    assert.equal(await page.locator("#kit-shop video source").count(), 1);
    assert.equal(await page.locator("#kit-shop video").getAttribute("preload"), "none");

    await messagesToggle.click();
    assert.equal(await kitToggle.getAttribute("aria-expanded"), "true");
    assert.equal(await messagesToggle.getAttribute("aria-expanded"), "true");

    await kitToggle.click();
    assert.equal(await kitToggle.getAttribute("aria-expanded"), "false");
    assert.equal(await page.locator("#kit-shop video").evaluate((video: HTMLVideoElement) => video.paused), true);

    await page.goto("http://127.0.0.1:5174/features#calendar", { waitUntil: "networkidle" });
    assert.equal(await page.getByTestId("feature-toggle-calendar").getAttribute("aria-expanded"), "true");
    assert.equal(await page.getByTestId("feature-toggle-kit-shop").getAttribute("aria-expanded"), "false");

    await page.locator('.tidi-features-toc a[href="#policies"]').click();
    assert.equal(await page.getByTestId("feature-toggle-policies").getAttribute("aria-expanded"), "true");
    assert.equal(page.url().includes("#policies"), true);
  } finally {
    await browser.close();
  }
});

test("the TeamHub website build does not publish the TiDI features guide", () => {
  const app = read("client/src/App.tsx");
  const teamhubEnv = read(".env.teamhub");

  assert.equal(app.includes("FeaturesPage"), false);
  assert.equal(app.includes('path="/features"'), false);
  assert.match(app, /import\.meta\.env\.VITE_BRAND === "tidi"/);
  assert.match(teamhubEnv, /VITE_BRAND=teamhub/);
});
