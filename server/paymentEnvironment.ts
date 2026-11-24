export function isPublishedDeployment(): boolean {
  return Boolean(
    process.env.REPLIT_DEPLOYMENT_ID ||
    process.env.REPLIT_DEPLOYMENT_ENVIRONMENT ||
    process.env.WEB_REPL_RENEWAL
  );
}

export function areMockPaymentsEnabled(): boolean {
  return !isPublishedDeployment();
}
