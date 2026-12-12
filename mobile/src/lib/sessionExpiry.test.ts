import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  notifySessionExpired,
  registerSessionExpiryHandler,
  resetSessionExpiry,
} from './sessionExpiry';

describe('mobile session expiry handling', () => {
  beforeEach(() => {
    resetSessionExpiry();
  });

  it('notifies the active handler once for repeated unauthorized requests', () => {
    const handler = jest.fn();
    registerSessionExpiryHandler(handler);

    notifySessionExpired();
    notifySessionExpired();

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('notifies a handler registered after the session expired', () => {
    notifySessionExpired();
    const handler = jest.fn();

    registerSessionExpiryHandler(handler);

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('allows notifications again after a successful session refresh', () => {
    const handler = jest.fn();
    registerSessionExpiryHandler(handler);

    notifySessionExpired();
    resetSessionExpiry();
    notifySessionExpired();

    expect(handler).toHaveBeenCalledTimes(2);
  });
});
