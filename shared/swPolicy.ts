export type FetchClass = "bypass" | "network-first" | "network-first-navigation";

export interface FetchDecisionInput {
  method: string;
  pathname: string;
  sameOrigin: boolean;
  mode: string;
  hasRange: boolean;
  upgrade: string | null;
  cacheMode?: string;
}

/**
 * Decide how the service worker treats a request.
 * API calls, the keep-awake probe, WebSockets, and byte-range audio must hit the network untouched.
 * Navigations are network-first so a new deploy is picked up on the next open.
 */
export function classifyFetch(input: FetchDecisionInput): FetchClass {
  if (!input.sameOrigin) return "bypass";
  if (input.upgrade && input.upgrade.toLowerCase() === "websocket") return "bypass";

  const path = input.pathname;
  if (path === "/ws" || path.startsWith("/ws/")) return "bypass";
  if (path === "/api" || path.startsWith("/api/")) return "bypass";
  if (path === "/healthz") return "bypass";
  if (path === "/sw.js") return "bypass";
  if (input.hasRange) return "bypass";
  if (input.method !== "GET") return "bypass";
  if (input.cacheMode === "only-if-cached" && input.mode !== "same-origin") return "bypass";
  if (input.mode === "navigate") return "network-first-navigation";
  return "network-first";
}
