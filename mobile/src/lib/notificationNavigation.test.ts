import { describe, expect, it } from '@jest/globals';
import { destinationForNotification } from './notificationNavigation';

describe('notification tap destinations', () => {
  it('opens the linked message for a general club notice', () => {
    expect(destinationForNotification({
      messageId: 'msg_notice',
      kind: 'general',
      eventId: null,
      actor: 'parent',
    })).toEqual({ pathname: '/(tabs)/messages', params: { messageId: 'msg_notice' } });
  });

  it('opens availability for a parent attendance request', () => {
    expect(destinationForNotification({
      messageId: 'msg_attend',
      kind: 'attendance_request',
      eventId: 'event_training',
      actor: 'parent',
    })).toEqual({ pathname: '/(tabs)/events', params: { eventId: 'event_training', focus: 'availability' } });
  });

  it('opens pitch-side attendance for a coach attendance request', () => {
    expect(destinationForNotification({
      messageId: 'msg_attend',
      kind: 'attendance_request',
      eventId: 'event_training',
      actor: 'coach',
    })).toEqual({ pathname: '/attendance/event_training', params: {} });
  });
});
