export function publicBrandHost(host?: string | null, forwardedHost?: string | null): string | undefined {
  const forwarded = forwardedHost?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const direct = host?.trim();
  return direct || undefined;
}
