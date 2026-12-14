import { classifyFetch, type FetchClass } from "../shared/swPolicy";

const CACHE = "vital-voice-v2";

interface WaitUntilEvent {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface WorkerFetchEvent extends WaitUntilEvent {
  request: Request;
  respondWith: (response: Promise<Response> | Response) => void;
}

interface VitalScope {
  location: { origin: string };
  skipWaiting: () => Promise<void>;
  clients: { claim: () => Promise<void> };
  addEventListener(type: "install" | "activate", listener: (event: WaitUntilEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: WorkerFetchEvent) => void): void;
}

const scope = self as unknown as VitalScope;

scope.addEventListener("install", (event) => {
  event.waitUntil(scope.skipWaiting());
});

scope.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await scope.clients.claim();
    })(),
  );
});

scope.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  const action = classifyFetch({
    method: request.method,
    pathname: url.pathname,
    sameOrigin: url.origin === scope.location.origin,
    mode: request.mode,
    hasRange: request.headers.has("range"),
    upgrade: request.headers.get("upgrade"),
    cacheMode: request.cache,
  });
  // Bypass means the browser performs the request itself. That preserves
  // WebSocket upgrades, live /api calls, /healthz, and /api/audio range responses.
  if (action === "bypass") return;
  event.respondWith(networkFirst(request, action));
});

async function networkFirst(request: Request, action: Exclude<FetchClass, "bypass">): Promise<Response> {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.status === 200 && response.type === "basic") {
      try {
        await cache.put(request, response.clone());
      } catch {
        // Caching is a convenience. A rejected put must not drop a live response.
      }
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (action === "network-first-navigation") {
      const shell = (await cache.match("/")) ?? (await cache.match("/index.html"));
      if (shell) return shell;
    }
    return new Response("Vital Voice is offline.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
