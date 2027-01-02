import type { ClubMessageKind } from "./schema";

export const ALWAYS_PUSH_MESSAGE_KINDS = ["urgent", "attendance_request", "reminder"] as const;
export const MUTABLE_PUSH_MESSAGE_KINDS = [
  "general",
  "team_update",
  "match_report",
  "kit_notice",
  "event_notice",
] as const;

export type NotificationPreferences = {
  muteGeneral: boolean;
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  muteGeneral: false,
};

export function shouldDeliverPushForKind(
  kind: ClubMessageKind,
  preferences: NotificationPreferences = DEFAULT_NOTIFICATION_PREFERENCES,
): boolean {
  if ((ALWAYS_PUSH_MESSAGE_KINDS as readonly string[]).includes(kind)) return true;
  if ((MUTABLE_PUSH_MESSAGE_KINDS as readonly string[]).includes(kind)) {
    return preferences.muteGeneral !== true;
  }
  return false;
}
