import type { Request } from "express";
import {
  TEAMHUB_PRODUCTION_ORIGINS,
  TIDI_PRODUCTION_ORIGINS,
} from "@shared/brand";

export function normaliseOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.origin === "null") return null;
    if (url.username || url.password) return null;
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function getAllowedWebsiteOrigins(): Set<string> {
  const configured = (process.env.AUTH_WEBSITE_ORIGINS || "")
    .split(",")
    .map((value) => normaliseOrigin(value.trim()))
    .filter((value): value is string => Boolean(value));

  const localDevelopmentOrigins = process.env.NODE_ENV === "production"
    ? []
    : ["http://localhost:3000", "http://localhost:5000", "http://localhost:5173", "http://localhost:5174"];

  return new Set([
    ...TEAMHUB_PRODUCTION_ORIGINS,
    ...TIDI_PRODUCTION_ORIGINS,
    ...configured,
    ...localDevelopmentOrigins,
  ]);
}

export function isAllowedWebsiteOrigin(value: string | undefined): value is string {
  const origin = normaliseOrigin(value);
  return Boolean(origin && getAllowedWebsiteOrigins().has(origin));
}

/**
 * Resolve the browser-facing website origin. Site proxy deployments set
 * X-Forwarded-Host and X-Forwarded-Proto explicitly before forwarding /api.
 */
export function getWebsiteOriginFromRequest(req: Request): string | null {
  const browserOrigin = normaliseOrigin(req.get("origin"));
  if (browserOrigin && getAllowedWebsiteOrigins().has(browserOrigin)) {
    return browserOrigin;
  }

  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = forwardedHost || req.get("host");
  const protocol = forwardedProto || req.protocol;
  if (!host || !protocol) return null;

  const forwardedOrigin = normaliseOrigin(`${protocol}://${host}`);
  return forwardedOrigin && getAllowedWebsiteOrigins().has(forwardedOrigin)
    ? forwardedOrigin
    : null;
}

export function getForwardedRequestOrigin(req: Request): string | null {
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = forwardedHost || req.get("host");
  const protocol = forwardedProto || req.protocol;
  return host && protocol ? normaliseOrigin(`${protocol}://${host}`) : null;
}

export function getApiPublicOrigin(): string | null {
  const configured = process.env.API_PUBLIC_URL || process.env.EXPO_PUBLIC_API_URL;
  const fromReplitDomains = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
  const value = configured || (fromReplitDomains ? `https://${fromReplitDomains}` : "");
  return normaliseOrigin(value);
}

