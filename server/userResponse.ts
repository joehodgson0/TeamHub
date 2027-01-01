export function userWithoutSecret<T>(user: T): T {
  if (!user || typeof user !== "object") return user;
  const copy = { ...(user as Record<string, unknown>) };
  delete copy.password;
  return copy as T;
}
