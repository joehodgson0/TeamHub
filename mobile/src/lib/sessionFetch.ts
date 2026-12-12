import { API_BASE_URL } from './config';
import { notifySessionExpired } from './sessionExpiry';

const unauthenticatedEndpoints = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/user-session',
  '/api/auth/logout-traditional',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/csrf-token',
  '/api/team-invitations/details',
]);

let interceptorInstalled = false;

function isProtectedApiRequest(input: RequestInfo | URL): boolean {
  const requestUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;

  try {
    const apiOrigin = new URL(API_BASE_URL).origin;
    const request = new URL(requestUrl, API_BASE_URL);
    if (request.origin !== apiOrigin) return false;

    const path = request.pathname;
    return !unauthenticatedEndpoints.has(path) && !path.startsWith('/api/public/');
  } catch {
    return false;
  }
}

export function installSessionFetchInterceptor() {
  if (interceptorInstalled) return;

  const originalFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const response = await originalFetch(input, init);
    if (response.status === 401 && isProtectedApiRequest(input)) {
      notifySessionExpired();
    }
    return response;
  };

  interceptorInstalled = true;
}
