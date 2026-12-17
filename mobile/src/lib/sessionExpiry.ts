type SessionExpiryHandler = () => void;

let handler: SessionExpiryHandler | null = null;
let expiryNotified = false;

export function registerSessionExpiryHandler(nextHandler: SessionExpiryHandler) {
  handler = nextHandler;
  if (expiryNotified) nextHandler();

  return () => {
    if (handler === nextHandler) handler = null;
  };
}

export function notifySessionExpired() {
  if (expiryNotified) return;
  expiryNotified = true;
  handler?.();
}

export function resetSessionExpiry() {
  expiryNotified = false;
}
