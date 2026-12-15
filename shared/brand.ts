import { z } from "zod";

/**
 * Public brand presentation for TeamHub and TiDI.
 * This module never reads club, player, medical, or payment records.
 * A hostname, Origin, or X-Brand header only chooses marketing copy.
 */

export const brandIds = ["teamhub", "tidi"] as const;
export type BrandId = (typeof brandIds)[number];

export const TIDI_PRODUCTION_ORIGINS = [
  "https://tidisportsacademy.co.uk",
  "https://www.tidisportsacademy.co.uk",
] as const;

export const TEAMHUB_PRODUCTION_ORIGINS = [
  "https://teamhubuk.net",
  "https://www.teamhubuk.net",
] as const;

const PRIVATE_FIELD_NAMES = [
  "medical",
  "medicalNotes",
  "dateOfBirth",
  "address",
  "emergencyContact",
  "emergencyContacts",
  "players",
  "dependants",
  "dependents",
  "guardians",
  "fees",
  "payments",
  "password",
  "session",
  "email",
  "phone",
] as const;

export const publicBrandResponseSchema = z
  .object({
    id: z.enum(brandIds),
    name: z.string(),
    legalName: z.string(),
    access: z.literal("presentation-only"),
    clubs: z.array(z.never()).max(0),
    privateRecords: z.literal("not-included"),
  })
  .strict();

export type PublicBrandResponse = z.infer<typeof publicBrandResponseSchema>;

export const brandQuerySchema = z
  .object({
    clubId: z.string().max(80).optional(),
  })
  .catchall(z.unknown());

export interface BrandSignals {
  host?: string | null;
  origin?: string | null;
  brandHeader?: string | null;
  /** Client-supplied payload. Ignored. Included so tests can prove it is dropped. */
  untrusted?: unknown;
}

function hostnameOf(value: string | null | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const withProtocol = trimmed.includes("://") ? trimmed : `http://${trimmed}`;
    return new URL(withProtocol).hostname.toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

function portOf(value: string | null | undefined): string {
  if (!value) return "";
  try {
    const withProtocol = value.includes("://") ? value : `http://${value}`;
    return new URL(withProtocol).port;
  } catch {
    return "";
  }
}

function brandFromSignal(value: string | null | undefined): BrandId | null {
  const host = hostnameOf(value);
  const port = portOf(value);
  if (!host && !port) return null;
  if (
    host === "tidisportsacademy.co.uk" ||
    host.endsWith(".tidisportsacademy.co.uk") ||
    port === "5174"
  ) {
    return "tidi";
  }
  if (
    host === "teamhubuk.net" ||
    host.endsWith(".teamhubuk.net") ||
    port === "5000" ||
    port === "3000"
  ) {
    return "teamhub";
  }
  return null;
}

export function resolvePublicBrand(input: BrandSignals): BrandId {
  return (
    brandFromSignal(input.origin) ||
    brandFromSignal(input.host) ||
    (input.brandHeader?.trim().toLowerCase() === "tidi"
      ? "tidi"
      : input.brandHeader?.trim().toLowerCase() === "teamhub"
        ? "teamhub"
        : null) ||
    "teamhub"
  );
}

export function buildPublicBrandResponse(input: BrandSignals): PublicBrandResponse {
  void input.untrusted;
  const id = resolvePublicBrand(input);
  const response = {
    id,
    name: id === "tidi" ? "TiDI Sports Academy" : "TeamHub",
    legalName: id === "tidi" ? "TIDI Sports Academy Ltd" : "TeamHub",
    access: "presentation-only" as const,
    clubs: [] as never[],
    privateRecords: "not-included" as const,
  };
  return publicBrandResponseSchema.parse(response);
}

export function responseContainsPrivateMaterial(body: unknown, secret: string): boolean {
  const serialised = JSON.stringify(body);
  if (secret && serialised.includes(secret)) return true;
  return collectKeys(body).some((key) =>
    (PRIVATE_FIELD_NAMES as readonly string[]).includes(key),
  );
}

function collectKeys(value: unknown, found: string[] = []): string[] {
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    found.push(key);
    collectKeys(child, found);
  }
  return found;
}

export function publicBrandHttpResult(input: {
  host?: string | null;
  origin?: string | null;
  brandHeader?: string | null;
  query: unknown;
}): { status: number; body: PublicBrandResponse | { message: string } } {
  const parsed = brandQuerySchema.safeParse(input.query ?? {});
  if (!parsed.success) {
    return { status: 400, body: { message: "Invalid brand request" } };
  }
  return {
    status: 200,
    body: buildPublicBrandResponse({
      host: input.host,
      origin: input.origin,
      brandHeader: input.brandHeader,
      untrusted: parsed.data,
    }),
  };
}
