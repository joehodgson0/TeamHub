export function formatPenceAsGbp(pence: number): string {
  const sign = pence < 0 ? "-" : "";
  const absolute = Math.abs(pence);
  const pounds = Math.trunc(absolute / 100);
  const remainder = absolute % 100;
  return `${sign}£${pounds}.${String(remainder).padStart(2, "0")}`;
}

export function poundsInputToPence(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const match = trimmed.match(/^(\d+)(?:\.(\d{0,2}))?$/);
  if (!match) return Number.NaN;
  const pounds = Number(match[1]);
  const fraction = (match[2] || "").padEnd(2, "0");
  return pounds * 100 + Number(fraction || "0");
}
