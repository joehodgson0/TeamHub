export function isPublishedDeployment(): boolean {
  return Boolean(
    process.env.REPLIT_DEPLOYMENT_ID ||
    process.env.REPLIT_DEPLOYMENT_ENVIRONMENT ||
    process.env.WEB_REPL_RENEWAL
  );
}

export function areMockPaymentsEnabled(): boolean {
  if (isPublishedDeployment()) return false;
  const nodeEnv = (process.env.NODE_ENV || "").trim();
  return nodeEnv === "development" || nodeEnv === "test";
}
