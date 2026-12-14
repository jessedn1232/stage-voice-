import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { classifyFetch } from "../shared/swPolicy";
import { demoPhrase } from "../shared/phrasebook";
import { installOffer, isIosDevice, isIosSafari, isStandaloneMode } from "../src/lib/installTarget";
import type { WireSegment } from "../shared/wire";

const root = path.resolve("public");

function readPng(file: string) {
  const buffer = readFileSync(file);
  expect(buffer.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(buffer.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    colorType: buffer[25],
  };
}

describe("installable web app", () => {
  it("ships a Vital Voice manifest with standalone display and themed icons", () => {
    const manifest = JSON.parse(readFileSync(path.join(root, "manifest.webmanifest"), "utf8")) as {
      name: string;
      short_name: string;
      display: string;
      start_url: string;
      background_color: string;
      theme_color: string;
      icons: { src: string; sizes: string; type: string; purpose: string }[];
    };
    expect(manifest.name).toBe("Vital Voice");
    expect(manifest.short_name).toBe("Vital Voice");
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(manifest.background_color).toBe("#07130d");
    expect(manifest.theme_color).toBe("#07130d");
    expect(manifest.icons).toEqual([
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
    for (const icon of manifest.icons) {
      const file = path.join(root, icon.src);
      const size = Number(icon.sizes.slice(0, icon.sizes.indexOf("x")));
      const png = readPng(file);
      expect(png.width).toBe(size);
      expect(png.height).toBe(size);
      expect(png.colorType).toBe(2);
    }
  });

  it("includes opaque apple touch and favicon art at the home-screen sizes", () => {
    const apple = readPng(path.join(root, "apple-touch-icon.png"));
    expect(apple).toMatchObject({ width: 180, height: 180, colorType: 2 });
    const favicon = readPng(path.join(root, "favicon-32.png"));
    expect(favicon).toMatchObject({ width: 32, height: 32, colorType: 2 });
    expect(readFileSync(path.join(root, "favicon.svg"), "utf8")).toContain("#6db644");
    expect(readFileSync(path.join(root, "favicon.svg"), "utf8")).toContain("#07130d");
  });

  it("advertises the iOS standalone tags from index.html", () => {
    const html = readFileSync(path.resolve("index.html"), "utf8");
    expect(html).toContain('href="/manifest.webmanifest"');
    expect(html).toContain("viewport-fit=cover");
    expect(html).toContain('name="theme-color" content="#07130d"');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-status-bar-style" content="black-translucent"');
    expect(html).toContain('name="apple-mobile-web-app-title" content="Vital Voice"');
    expect(html).toContain('rel="apple-touch-icon" href="/apple-touch-icon.png"');
    expect(html).toContain("<title>Vital Voice</title>");
    const shell = readFileSync(path.resolve("src/components/Shell.tsx"), "utf8");
    const readme = readFileSync(path.resolve("README.md"), "utf8");
    const stage = readFileSync(path.resolve("src/pages/HostStudio.tsx"), "utf8");
    for (const source of [html, shell, readme, stage]) {
      expect(source).not.toMatch(/StageVoice|Stage Voice/);
    }
    expect(shell).toContain("Vital Voice");
    expect(stage).toContain("Vital");
    expect(readme.startsWith("# Vital Voice")).toBe(true);
  });

  it("pads the shell and the stage QR for the iPhone safe area", () => {
    const css = readFileSync(path.resolve("src/styles.css"), "utf8");
    expect(css).toContain("env(safe-area-inset-top)");
    expect(css).toContain("env(safe-area-inset-right)");
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).toContain("env(safe-area-inset-left)");
    expect(css).toContain("@media (display-mode: standalone)");
  });
});

describe("service worker request policy", () => {
  const same = {
    sameOrigin: true,
    mode: "cors",
    hasRange: false,
    upgrade: null,
    cacheMode: "default",
  };

  it("lets API, audio ranges, and WebSockets pass straight through", () => {
    expect(classifyFetch({ ...same, method: "GET", pathname: "/api/health" })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/healthz" })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/healthz", mode: "navigate" })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "POST", pathname: "/api/rooms" })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/api/audio/abc" })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/api/audio/abc", hasRange: true })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/ws" })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/ws/", upgrade: "websocket" })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/", upgrade: "WebSocket" })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/icons/icon-192.png", hasRange: true })).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/sw.js" })).toBe("bypass");
    expect(
      classifyFetch({ ...same, method: "GET", pathname: "/", sameOrigin: false, mode: "no-cors" }),
    ).toBe("bypass");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/app.js", cacheMode: "only-if-cached", mode: "no-cors" })).toBe(
      "bypass",
    );
  });

  it("uses network-first for navigations and for static assets", () => {
    expect(classifyFetch({ ...same, method: "GET", pathname: "/", mode: "navigate" })).toBe("network-first-navigation");
    expect(classifyFetch({ ...same, method: "GET", pathname: "/listen/AB2345", mode: "navigate" })).toBe(
      "network-first-navigation",
    );
    expect(classifyFetch({ ...same, method: "GET", pathname: "/assets/index-abc.js", mode: "same-origin" })).toBe(
      "network-first",
    );
    expect(classifyFetch({ ...same, method: "GET", pathname: "/manifest.webmanifest" })).toBe("network-first");
  });

  it("returns before respondWith when the policy says to bypass", () => {
    const source = readFileSync(path.resolve("src/sw.ts"), "utf8");
    const bypass = source.indexOf('if (action === "bypass") return');
    const respond = source.indexOf("event.respondWith");
    expect(source).toContain("classifyFetch");
    expect(bypass).toBeGreaterThan(-1);
    expect(respond).toBeGreaterThan(bypass);
    expect(source).toContain("fetch(request)");
  });
});

describe("add to home screen prompt", () => {
  const iphoneSafari =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  const iphoneChrome =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.0.0 Mobile/15E148 Safari/604.1";
  const ipadSafari =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  const desktopChrome =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

  it("hides when the app is already standalone or the prompt was dismissed", () => {
    expect(isStandaloneMode(true, undefined)).toBe(true);
    expect(isStandaloneMode(false, true)).toBe(true);
    expect(isStandaloneMode(false, false)).toBe(false);
    expect(isStandaloneMode(false, undefined)).toBe(false);
    expect(installOffer({ standalone: true, dismissed: false, hasNativePrompt: true, ios: true })).toBe("hidden");
    expect(installOffer({ standalone: false, dismissed: true, hasNativePrompt: true, ios: true })).toBe("hidden");
  });

  it("offers the native prompt on Chromium and the share-sheet guide on iOS", () => {
    expect(installOffer({ standalone: false, dismissed: false, hasNativePrompt: true, ios: false })).toBe("native");
    expect(installOffer({ standalone: false, dismissed: false, hasNativePrompt: false, ios: true })).toBe("ios");
    expect(installOffer({ standalone: false, dismissed: false, hasNativePrompt: true, ios: true })).toBe("native");
    expect(installOffer({ standalone: false, dismissed: false, hasNativePrompt: false, ios: false })).toBe("hidden");
    expect(isIosSafari(iphoneSafari, "iPhone", 5)).toBe(true);
    expect(isIosDevice(iphoneChrome, "iPhone", 5)).toBe(true);
    expect(isIosSafari(iphoneChrome, "iPhone", 5)).toBe(false);
    expect(isIosSafari(ipadSafari, "MacIntel", 5)).toBe(true);
    expect(isIosDevice(desktopChrome, "Win32", 0)).toBe(false);
    expect(isIosSafari(desktopChrome, "MacIntel", 0)).toBe(false);
  });
});

describe("static shell beside the live API", () => {
  const dir = mkdtemp(path.join(tmpdir(), "vital-voice-"));
  let app: Awaited<ReturnType<typeof createApp>> & { base: string };

  beforeAll(async () => {
    const staticRoot = await dir;
    await writeFile(path.join(staticRoot, "index.html"), "<!doctype html><title>Vital Voice</title>");
    await writeFile(
      path.join(staticRoot, "manifest.webmanifest"),
      JSON.stringify({ name: "Vital Voice", start_url: "/", display: "standalone" }),
    );
    await writeFile(path.join(staticRoot, "sw.js"), "self.addEventListener('fetch', () => undefined);\n");
    const created = createApp({
      env: {},
      freeProviders: false,
      staticRoot,
      synthesize: async () => ({ engine: "openai", audio: Buffer.from("0123456789"), contentType: "audio/mpeg" }),
    });
    await new Promise<void>((resolve) => {
      created.server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = created.server.address() as AddressInfo;
    app = { ...created, base: `http://127.0.0.1:${address.port}` };
  });

  afterAll(async () => {
    await app.close();
    await rm(await dir, { recursive: true, force: true });
  });

  it("serves the manifest, service worker, and listen route without swallowing the API", async () => {
    const manifest = await fetch(`${app.base}/manifest.webmanifest`);
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get("content-type")).toContain("application/manifest+json");
    expect(manifest.headers.get("cache-control")).toContain("no-cache");
    expect(((await manifest.json()) as { name: string }).name).toBe("Vital Voice");

    const worker = await fetch(`${app.base}/sw.js`);
    expect(worker.status).toBe(200);
    expect(worker.headers.get("content-type")).toContain("javascript");
    expect(worker.headers.get("cache-control")).toContain("no-cache");
    expect(worker.headers.get("service-worker-allowed")).toBe("/");

    const listen = await fetch(`${app.base}/listen/AB2345`);
    expect(listen.status).toBe(200);
    expect(listen.headers.get("content-type")).toContain("text/html");
    expect(listen.headers.get("cache-control")).toContain("no-cache");
    expect(await listen.text()).toContain("Vital Voice");

    const health = await fetch(`${app.base}/api/health`);
    expect(health.status).toBe(200);
    expect(health.headers.get("content-type")).toContain("application/json");

    const healthz = await fetch(`${app.base}/healthz`);
    expect(healthz.status).toBe(200);
    expect(healthz.headers.get("content-type")).toContain("text/plain");
    expect(await healthz.text()).toBe("ok");

    const missing = await fetch(`${app.base}/icons/missing.png`);
    expect(missing.status).toBe(404);
  });

  it("still answers ranged /api/audio requests when the shell is mounted", async () => {
    const created = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const room = (await created.json()) as { code: string };
    const uttered = await fetch(`${app.base}/api/rooms/${room.code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: demoPhrase("en") }),
    });
    expect(uttered.status).toBe(200);
    const body = (await uttered.json()) as { segment: WireSegment };
    expect(body.segment.audioUrl).toMatch(/^\/api\/audio\//);
    const audio = await fetch(`${app.base}${body.segment.audioUrl}`, { headers: { Range: "bytes=0-3" } });
    expect(audio.status).toBe(206);
    expect(audio.headers.get("content-type")).toContain("audio/mpeg");
    expect(audio.headers.get("content-range")).toBe("bytes 0-3/10");
    expect(Buffer.from(await audio.arrayBuffer()).toString()).toBe("0123");
  });
});
