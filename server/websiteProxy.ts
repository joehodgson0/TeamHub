import express, { type Request, type Response } from "express";
import helmet from "helmet";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { brandIds, type BrandId } from "@shared/brand";

function requiredOrigin(name: string): URL {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} must be set for a standalone website deployment`);
  const parsed = new URL(value);
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
    throw new Error(`${name} must use HTTPS outside local development`);
  }
  return parsed;
}

function getSiteBrand(): BrandId {
  const brand = process.env.SITE_BRAND;
  if (!brandIds.includes(brand as BrandId)) {
    throw new Error("SITE_BRAND must be set to 'teamhub' or 'tidi'");
  }
  return brand as BrandId;
}

const siteBrand = getSiteBrand();
const apiOrigin = requiredOrigin("API_ORIGIN");
const siteDirectory = path.resolve(import.meta.dirname, siteBrand);
const app = express();

if (!fs.existsSync(path.join(siteDirectory, "index.html"))) {
  throw new Error(`Built ${siteBrand} website files were not found in ${siteDirectory}`);
}

app.set("trust proxy", 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "script-src": ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://js.stripe.com", "https://replit.com"],
      "connect-src": [
        "'self'",
        "*.replit.dev",
        "*.replit.app",
        "https://replit.com",
        "https://api.stripe.com",
        "https://r.stripe.com",
        "https://q.stripe.com",
        "https://m.stripe.network",
      ],
      "frame-src": ["'self'", "https://js.stripe.com", "https://hooks.stripe.com"],
    },
  },
}));

const hopByHopHeaders = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function proxyApiRequest(req: Request, res: Response) {
  const destination = new URL(req.originalUrl, apiOrigin);
  const headers: http.OutgoingHttpHeaders = { ...req.headers };
  for (const name of hopByHopHeaders) delete headers[name];
  headers.host = destination.host;
  headers["x-forwarded-host"] = req.get("host") || "";
  headers["x-forwarded-proto"] = req.protocol;
  headers["x-forwarded-for"] = req.ip;

  const client = destination.protocol === "https:" ? https : http;
  const upstream = client.request(destination, {
    method: req.method,
    headers,
  }, (upstreamResponse) => {
    for (const [name, value] of Object.entries(upstreamResponse.headers)) {
      if (value !== undefined && !hopByHopHeaders.has(name.toLowerCase())) {
        res.setHeader(name, value);
      }
    }
    res.status(upstreamResponse.statusCode || 502);
    upstreamResponse.pipe(res);
  });

  upstream.on("error", (error) => {
    console.error(`[website-proxy] API request failed (${siteBrand}):`, error.message);
    if (!res.headersSent) {
      res.status(502).json({ message: "The TeamHub API is temporarily unavailable." });
    } else {
      res.destroy(error);
    }
  });

  req.pipe(upstream);
}

app.get("/healthz", (_req, res) => {
  res.json({ healthy: true, site: siteBrand });
});

app.use("/api", proxyApiRequest);
app.use(express.static(siteDirectory, { index: false }));
app.get("*", (_req, res) => {
  res.sendFile(path.join(siteDirectory, "index.html"));
});

const port = Number.parseInt(process.env.PORT || "5000", 10);
app.listen(port, "0.0.0.0", () => {
  console.log(`[website-proxy] ${siteBrand} site listening on port ${port}`);
  console.log(`[website-proxy] API requests forward to ${apiOrigin.origin}`);
});
