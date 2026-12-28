import assert from "node:assert/strict";
import test from "node:test";
import { publicBrandHost } from "./brand-request.ts";
import { resolvePublicBrand } from "./brand.ts";

test("brand host prefers the reverse-proxy forwarded host", () => {
  assert.equal(publicBrandHost("api.internal:5000", "www.tidisportsacademy.co.uk"), "www.tidisportsacademy.co.uk");
  assert.equal(publicBrandHost("localhost:5000", null), "localhost:5000");
  assert.equal(
    resolvePublicBrand({ host: publicBrandHost("api.internal:5000", "www.tidisportsacademy.co.uk") }),
    "tidi",
  );
});
