/** Pure helpers for FR-06 squad-number availability. */

export const DEFAULT_SQUAD_NUMBER_MIN = 1;
export const DEFAULT_SQUAD_NUMBER_MAX = 99;

export const ACTIVE_SQUAD_NUMBER_STATUSES = ["requested", "reserved", "approved"] as const;
export type ActiveSquadNumberStatus = (typeof ACTIVE_SQUAD_NUMBER_STATUSES)[number];
export type SquadNumberStatus = ActiveSquadNumberStatus | "rejected" | "released";

export function isActiveSquadNumberStatus(status: string): status is ActiveSquadNumberStatus {
  return (ACTIVE_SQUAD_NUMBER_STATUSES as readonly string[]).includes(status);
}

export function listAvailableSquadNumbers(input: {
  min: number;
  max: number;
  takenNumbers: Iterable<number>;
}): number[] {
  const taken = new Set(input.takenNumbers);
  const available: number[] = [];
  for (let number = input.min; number <= input.max; number += 1) {
    if (!taken.has(number)) available.push(number);
  }
  return available;
}

export function isSquadNumberInRange(number: number, min: number, max: number): boolean {
  return Number.isInteger(number) && number >= min && number <= max;
}
