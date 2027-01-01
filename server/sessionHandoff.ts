import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const WEBSITE_HANDOFF_TTL_MS = 2 * 60 * 1000;

const HANDOFF_AAD = Buffer.from("teamhub-website-session-handoff-v1");

export interface WebsiteSessionHandoff {
  sessionId: string;
  nonce: string;
  origin: string;
  expiresAt: number;
}

function deriveKey(secret: string): Buffer {
  if (!secret) throw new Error("SESSION_SECRET is required for website session handoff");
  return createHash("sha256").update(secret).digest();
}

export function createWebsiteSessionHandoff(
  handoff: WebsiteSessionHandoff,
  secret: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  cipher.setAAD(HANDOFF_AAD);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(handoff), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function readWebsiteSessionHandoff(
  token: string,
  secret: string,
  now = Date.now(),
): WebsiteSessionHandoff | null {
  if (!token || token.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;

  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), iv);
    decipher.setAAD(HANDOFF_AAD);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(plaintext) as Partial<WebsiteSessionHandoff>;

    if (
      typeof parsed.sessionId !== "string" ||
      parsed.sessionId.length < 1 ||
      parsed.sessionId.length > 256 ||
      typeof parsed.nonce !== "string" ||
      parsed.nonce.length < 32 ||
      typeof parsed.origin !== "string" ||
      typeof parsed.expiresAt !== "number" ||
      !Number.isSafeInteger(parsed.expiresAt) ||
      parsed.expiresAt <= now
    ) {
      return null;
    }

    const origin = new URL(parsed.origin);
    if (origin.origin !== parsed.origin || (origin.protocol !== "https:" && origin.hostname !== "localhost")) {
      return null;
    }

    return {
      sessionId: parsed.sessionId,
      nonce: parsed.nonce,
      origin: parsed.origin,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}
