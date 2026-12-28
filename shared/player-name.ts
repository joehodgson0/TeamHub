export function splitPlayerName(name: string): { name: string; firstName: string; lastName: string } {
  const normalized = name.trim().replace(/\s+/g, " ");
  const [firstName, ...rest] = normalized.split(" ");
  return {
    name: normalized,
    firstName: firstName || normalized,
    lastName: rest.join(" ") || firstName || normalized,
  };
}
