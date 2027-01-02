export type NotificationActor = 'parent' | 'coach' | 'staff';

export type NotificationPayload = {
  messageId?: string | null;
  kind?: string | null;
  eventId?: string | null;
  actor: NotificationActor;
};

export type NotificationDestination = {
  pathname: string;
  params: Record<string, string>;
};

export function destinationForNotification(payload: NotificationPayload): NotificationDestination {
  if (payload.kind === 'attendance_request' && payload.eventId) {
    if (payload.actor === 'coach') {
      return { pathname: `/attendance/${payload.eventId}`, params: {} };
    }
    return {
      pathname: '/(tabs)/events',
      params: { eventId: payload.eventId, focus: 'availability' },
    };
  }

  if (payload.eventId && payload.kind !== 'general') {
    return {
      pathname: '/(tabs)/events',
      params: { eventId: payload.eventId, focus: payload.actor === 'coach' ? 'attendance' : 'availability' },
    };
  }

  if (payload.messageId) {
    return { pathname: '/(tabs)/messages', params: { messageId: payload.messageId } };
  }

  return { pathname: '/(tabs)/messages', params: {} };
}

export function actorFromRoles(roles: string[] | undefined): NotificationActor {
  if (roles?.includes('coach')) return 'coach';
  if (roles?.includes('parent')) return 'parent';
  return 'staff';
}
