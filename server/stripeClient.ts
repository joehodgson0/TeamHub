import Stripe from "stripe";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { runMigrations, StripeSync } from "stripe-replit-sync";
import type { PaymentMode } from "@shared/schema";
import { areMockPaymentsEnabled } from "./paymentEnvironment";

export type ConfiguredStripeMode = PaymentMode | "disabled";

type StripeCredentials = {
  secretKey: string;
  publishableKey?: string;
  webhookSecret?: string;
};

let managedWebhookReady = false;

function getRequestedMode(): ConfiguredStripeMode {
  const configured = process.env.PAYMENT_MODE?.trim().toLowerCase();
  if (configured === "disabled" || configured === "off") return "disabled";
  if (configured === "test" || configured === "live") return configured;
  return process.env.NODE_ENV === "production" ? "disabled" : "test";
}

function keyMatchesMode(key: string, mode: PaymentMode, kind: "secret" | "publishable"): boolean {
  const prefix = kind === "secret" ? (mode === "live" ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/) : (mode === "live" ? /^pk_live_/ : /^pk_test_/);
  return prefix.test(key);
}

export function getConfiguredStripeMode(): ConfiguredStripeMode {
  const mode = getRequestedMode();
  if (mode === "disabled") return mode;
  if (process.env.NODE_ENV === "production" && mode !== "test" && mode !== "live") return "disabled";
  if (process.env.NODE_ENV !== "production" && mode !== "test") return "disabled";
  return mode;
}

export async function getStripeCredentials(): Promise<StripeCredentials> {
  const connectors = new ReplitConnectors();
  const headers = await connectors.getProxyHeaders("stripe");
  delete headers["Connector-Name"];
  const connectorsOrigin = new URL(connectors.getProxyUrl()).origin;

  const response = await fetch(
    `${connectorsOrigin}/api/v2/connection?include_secrets=true&connector_names=stripe`,
    {
      headers: {
        Accept: "application/json",
        ...headers,
      },
      signal: AbortSignal.timeout(10_000),
    },
  );

  if (!response.ok) {
    throw new Error("Could not load Stripe configuration from Replit.");
  }

  const data = await response.json() as {
    items?: Array<{ settings?: Record<string, unknown> }>;
  };
  const settings = data.items?.[0]?.settings;
  const mode = getConfiguredStripeMode();
  if (mode === "disabled") {
    throw new Error("Stripe payments are disabled in this environment.");
  }
  const modeSuffix = mode.toUpperCase();
  const secretKey = process.env[`STRIPE_SECRET_KEY_${modeSuffix}`]
    || (typeof settings?.secret_key === "string" ? settings.secret_key : "")
    || (typeof settings?.secret === "string" ? settings.secret : "");
  const publishableKey = process.env[`STRIPE_PUBLISHABLE_KEY_${modeSuffix}`]
    || (typeof settings?.publishable_key === "string" ? settings.publishable_key : "")
    || (typeof settings?.publishableKey === "string" ? settings.publishableKey : "")
    || (typeof settings?.publishable === "string" ? settings.publishable : "")
    || undefined;
  const connectedWebhookSecret = typeof settings?.webhook_secret === "string"
    ? settings.webhook_secret
    : undefined;

  if (!secretKey) {
    throw new Error("Stripe is connected but no API key is available.");
  }

  const webhookSecret = connectedWebhookSecret
    || process.env[`STRIPE_WEBHOOK_SECRET_${mode.toUpperCase()}`]
    || process.env.STRIPE_WEBHOOK_SECRET;
  if (!keyMatchesMode(secretKey, mode, "secret")) {
    throw new Error(`Stripe is not configured with a ${mode}-mode API key.`);
  }
  if (publishableKey && !keyMatchesMode(publishableKey, mode, "publishable")) {
    throw new Error(`Stripe is not configured with a ${mode}-mode publishable key.`);
  }

  return { secretKey, publishableKey, webhookSecret };
}

export async function getStripeSync(): Promise<StripeSync> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required for Stripe payment sync.");
  const credentials = await getStripeCredentials();
  return new StripeSync({
    poolConfig: { connectionString: databaseUrl },
    stripeSecretKey: credentials.secretKey,
    stripeWebhookSecret: credentials.webhookSecret || "",
  });
}

export async function initializeStripeConnect(): Promise<void> {
  managedWebhookReady = false;
  const mode = getConfiguredStripeMode();
  if (mode === "disabled") {
    console.info("[stripe] Payments are disabled; skipping Stripe sync setup.");
    return;
  }

  try {
    console.info(`[stripe] Starting ${mode}-mode payment setup.`);
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("DATABASE_URL is required for Stripe payment sync.");
    await getStripeCredentials();
    console.info("[stripe] Connected Stripe keys are available.");
    await runMigrations({ databaseUrl });
    console.info("[stripe] Stripe sync schema is ready.");

    const stripeSync = await getStripeSync();
    const configuredDomains = process.env.REPLIT_DOMAINS?.split(",").map((domain) => domain.trim()).filter(Boolean);
    const domain = configuredDomains?.[0] || process.env.REPLIT_DEV_DOMAIN;
    if (!domain) throw new Error("No public Replit domain is configured for the Stripe webhook.");

    const webhookUrl = `https://${domain}/api/webhooks/stripe`;
    await stripeSync.findOrCreateManagedWebhook(webhookUrl, {
      enabled_events: ["*"],
      description: "TeamHub payment and Stripe data updates",
    });
    managedWebhookReady = true;
    console.info(`[stripe] Managed ${mode}-mode webhook is ready.`);

    void stripeSync.syncBackfill({ object: "all" })
      .then(() => console.info("[stripe] Existing Stripe data sync completed."))
      .catch((error) => {
        const errorName = error instanceof Error ? error.name : "UnknownError";
        console.error("[stripe] Existing Stripe data sync failed:", errorName);
      });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("[stripe] Payment setup failed; checkout remains disabled:", errorName);
  }
}

export function isManagedStripeWebhookReady(): boolean {
  return managedWebhookReady;
}

export function getStripeConnectWebhookSecret(mode = getConfiguredStripeMode()): string | null {
  if (mode === "disabled") return null;
  const secret = process.env[`STRIPE_CONNECT_WEBHOOK_SECRET_${mode.toUpperCase()}`]?.trim();
  return secret || null;
}

export async function getUncachableStripeClient(): Promise<Stripe> {
  const { secretKey } = await getStripeCredentials();
  return new Stripe(secretKey);
}

export async function getStripePublicConfig() {
  const mode = getConfiguredStripeMode();
  const mockEnabled = areMockPaymentsEnabled();

  if (mode === "disabled") {
    return {
      enabled: false,
      mode,
      connectWebhookReady: false,
      mockEnabled,
      publishableKey: null,
      applePayMerchantId: null,
      googlePayEnabled: true,
      message: "Stripe payments are disabled in this environment.",
    };
  }

  try {
    const credentials = await getStripeCredentials();
    const connectWebhookReady = Boolean(getStripeConnectWebhookSecret(mode));
    const enabled = Boolean(credentials.publishableKey && managedWebhookReady && connectWebhookReady);
    return {
      enabled,
      mode,
      connectWebhookReady,
      mockEnabled,
      publishableKey: enabled ? credentials.publishableKey : null,
      applePayMerchantId: process.env.APPLE_PAY_MERCHANT_ID || null,
      googlePayEnabled: true,
      message: enabled
        ? null
        : !connectWebhookReady
          ? "Stripe Connect webhook setup is required before checkout can be enabled."
          : "Stripe needs a publishable key and webhook configuration before checkout can be enabled.",
    };
  } catch {
    return {
      enabled: false,
      mode,
      connectWebhookReady: false,
      mockEnabled,
      publishableKey: null,
      applePayMerchantId: null,
      googlePayEnabled: true,
      message: "Stripe is not ready in this environment.",
    };
  }
}
