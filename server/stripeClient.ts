import Stripe from "stripe";
import type { PaymentMode } from "@shared/schema";

export type ConfiguredStripeMode = PaymentMode | "disabled";

type StripeCredentials = {
  secretKey: string;
  publishableKey?: string;
  webhookSecret?: string;
};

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
  if (process.env.NODE_ENV === "production" && mode !== "live") return "disabled";
  if (process.env.NODE_ENV !== "production" && mode !== "test") return "disabled";
  return mode;
}

export async function getStripeCredentials(): Promise<StripeCredentials> {
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const replitToken = process.env.REPL_IDENTITY
    ? `repl ${process.env.REPL_IDENTITY}`
    : process.env.WEB_REPL_RENEWAL
      ? `depl ${process.env.WEB_REPL_RENEWAL}`
      : null;

  if (!hostname || !replitToken) {
    throw new Error("Stripe is not connected to this environment.");
  }

  const response = await fetch(
    `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=stripe`,
    {
      headers: {
        Accept: "application/json",
        X_REPLIT_TOKEN: replitToken,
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
  const secretKey = typeof settings?.secret_key === "string" ? settings.secret_key : "";
  const publishableKey = typeof settings?.publishable_key === "string"
    ? settings.publishable_key
    : typeof settings?.publishableKey === "string"
      ? settings.publishableKey
      : undefined;
  const webhookSecret = typeof settings?.webhook_secret === "string"
    ? settings.webhook_secret
    : undefined;

  if (!secretKey) {
    throw new Error("Stripe is connected but no API key is available.");
  }

  const mode = getConfiguredStripeMode();
  if (mode === "disabled") {
    throw new Error("Stripe payments are disabled in this environment.");
  }
  if (!keyMatchesMode(secretKey, mode, "secret")) {
    throw new Error(`Stripe is not configured with a ${mode}-mode API key.`);
  }
  if (publishableKey && !keyMatchesMode(publishableKey, mode, "publishable")) {
    throw new Error(`Stripe is not configured with a ${mode}-mode publishable key.`);
  }

  return { secretKey, publishableKey, webhookSecret };
}

export async function getUncachableStripeClient(): Promise<Stripe> {
  const { secretKey } = await getStripeCredentials();
  return new Stripe(secretKey);
}

export async function getStripePublicConfig() {
  const mode = getConfiguredStripeMode();
  const mockEnabled = process.env.NODE_ENV !== "production";

  if (mode === "disabled") {
    return {
      enabled: false,
      mode,
      mockEnabled,
      publishableKey: null,
      applePayMerchantId: null,
      googlePayEnabled: true,
      message: "Stripe payments are disabled in this environment.",
    };
  }

  try {
    const credentials = await getStripeCredentials();
    const enabled = Boolean(
      credentials.publishableKey &&
      credentials.webhookSecret,
    );
    return {
      enabled,
      mode,
      mockEnabled,
      publishableKey: enabled ? credentials.publishableKey : null,
      applePayMerchantId: process.env.APPLE_PAY_MERCHANT_ID || null,
      googlePayEnabled: true,
      message: enabled
        ? null
        : "Stripe needs a publishable key and webhook configuration before checkout can be enabled.",
    };
  } catch {
    return {
      enabled: false,
      mode,
      mockEnabled,
      publishableKey: null,
      applePayMerchantId: null,
      googlePayEnabled: true,
      message: "Stripe is not ready in this environment.",
    };
  }
}
