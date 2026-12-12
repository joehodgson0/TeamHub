import { QueryClient, QueryFunction } from "@tanstack/react-query";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

const unauthenticatedPaths = new Set([
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/user-session",
  "/api/auth/logout-traditional",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/csrf-token",
  "/api/team-invitations/details",
]);

let redirectingAfterSessionExpiry = false;

function getPathname(url: string) {
  try {
    return new URL(url, window.location.origin).pathname;
  } catch {
    return url.split("?")[0];
  }
}

function shouldExpireSession(url: string) {
  const path = getPathname(url);
  return !unauthenticatedPaths.has(path) && !path.startsWith("/api/public/");
}

function expireBrowserSession() {
  if (typeof window === "undefined" || redirectingAfterSessionExpiry) return;
  redirectingAfterSessionExpiry = true;
  queryClient.clear();

  void fetch("/api/auth/logout-traditional", {
    method: "POST",
    credentials: "include",
  }).catch(() => undefined);

  if (window.location.pathname !== "/login") {
    window.location.replace("/login?session-expired=1");
  }
}

// Fetches and caches the CSRF token for the current page session
let csrfTokenCache: string | null = null;
async function getCsrfToken(): Promise<string> {
  if (csrfTokenCache) return csrfTokenCache;
  try {
    const res = await fetch("/api/csrf-token", { credentials: "include" });
    const data = await res.json();
    csrfTokenCache = data.csrfToken || "";
    return csrfTokenCache ?? "";
  } catch {
    return "";
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const isMutating = method !== "GET" && method !== "HEAD";
  const headers: Record<string, string> = data ? { "Content-Type": "application/json" } : {};
  if (isMutating) {
    headers["X-CSRF-Token"] = await getCsrfToken();
  }
  const res = await fetch(url, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
  });

  if (res.status === 401 && shouldExpireSession(url)) {
    expireBrowserSession();
  }
  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const url = queryKey.join("/") as string;
    const res = await fetch(url, {
      credentials: "include",
    });

    if (res.status === 401) {
      const isSessionCheck = getPathname(url) === "/api/auth/user-session";
      if (isSessionCheck) {
        if (queryClient.getQueryData(queryKey)) expireBrowserSession();
        return null;
      }

      if (shouldExpireSession(url)) expireBrowserSession();
      if (unauthorizedBehavior === "returnNull") return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "returnNull" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: 5 * 60 * 1000, // 5 minutes
      retry: false,
      refetchOnMount: false,
    },
    mutations: {
      retry: false,
    },
  },
});
