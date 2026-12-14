/**
 * Points browser API calls at another origin when the TiDI site is deployed
 * separately from the TeamHub API. Same-origin deployments, including the
 * local Vite proxy, leave VITE_API_ORIGIN empty and do not patch fetch.
 */
export function installApiOrigin() {
  const origin = (import.meta.env.VITE_API_ORIGIN || "").replace(/\/$/, "");
  if (!origin || typeof window === "undefined") return;

  const brand = import.meta.env.VITE_BRAND === "tidi" ? "tidi" : "teamhub";
  const original = window.fetch.bind(window);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/api")) {
      const headers = new Headers(init?.headers);
      if (!headers.has("X-Brand")) headers.set("X-Brand", brand);
      return original(`${origin}${input}`, {
        ...init,
        headers,
        credentials: init?.credentials ?? "include",
      });
    }
    return original(input, init);
  };
}
