import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ShareButton } from "../src/components/ShareButton";
import { joinUrl } from "../src/lib/qr";
import {
  appShare,
  chooseShareData,
  isAbortError,
  listenerUrl,
  performShare,
  roomShare,
  type ShareFields,
} from "../src/lib/share";
import { HostStudio } from "../src/pages/HostStudio";
import { Landing } from "../src/pages/Landing";
import { ListenPage } from "../src/pages/Listen";

const origin = "https://vital-voice.onrender.com";
const code = "AB2345";

describe("share payloads", () => {
  it("shares the app origin with the Vital Voice title and a short invitation", () => {
    expect(appShare(`${origin}/`)).toEqual({
      title: "Vital Voice",
      text: "Live AI voice translation for events — open on your phone",
      url: origin,
    });
  });

  it("shares the listener url the QR code encodes", () => {
    expect(listenerUrl(origin, code)).toBe(`${origin}/listen/${code}`);
    expect(roomShare(`${origin}/`, code)).toEqual({
      title: "Vital Voice",
      text: `Join the live translation — room ${code}`,
      url: `${origin}/listen/${code}`,
    });
    vi.stubGlobal("window", { location: { origin } });
    try {
      expect(joinUrl(code)).toBe(listenerUrl(origin, code));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("share fallbacks", () => {
  const payload = roomShare(origin, code);

  it("uses the full title, text, and url when the share sheet accepts them", async () => {
    const shared: ShareFields[] = [];
    const result = await performShare(payload, {
      share: async (data) => {
        shared.push(data);
      },
    });
    expect(result).toEqual({ status: "shared" });
    expect(shared).toEqual([{ title: payload.title, text: payload.text, url: payload.url }]);
  });

  it("picks the first payload canShare accepts and calls share once", () => {
    const chosen = chooseShareData(payload, (data) => Object.keys(data).join(",") === "url");
    expect(chosen).toEqual({ url: payload.url });
  });

  it("ignores a cancelled share sheet and does not copy", async () => {
    const writeText = vi.fn();
    const prompt = vi.fn();
    const result = await performShare(payload, {
      share: async () => {
        throw new DOMException("Share canceled", "AbortError");
      },
      writeText,
      prompt,
    });
    expect(isAbortError(new DOMException("Share canceled", "AbortError"))).toBe(true);
    expect(result).toEqual({ status: "cancelled" });
    expect(writeText).not.toHaveBeenCalled();
    expect(prompt).not.toHaveBeenCalled();
  });

  it("copies the link when share is missing or fails for another reason", async () => {
    const denied = await performShare(payload, {
      share: async () => {
        throw new Error("share unavailable");
      },
      writeText: async (value) => {
        expect(value).toBe(payload.url);
      },
    });
    expect(denied).toEqual({ status: "copied" });

    let copied = "";
    const missing = await performShare(appShare(origin), {
      writeText: async (value) => {
        copied = value;
      },
    });
    expect(missing).toEqual({ status: "copied" });
    expect(copied).toBe(origin);
  });

  it("falls through to a prompt and still returns the url when the clipboard fails", async () => {
    const prompt = vi.fn(() => null);
    const result = await performShare(payload, {
      canShare: () => false,
      share: async () => {
        throw new Error("share should not run");
      },
      writeText: async () => {
        throw new Error("denied");
      },
      prompt,
    });
    expect(result).toEqual({ status: "manual", url: payload.url });
    expect(prompt).toHaveBeenCalledWith("Copy this link:", payload.url);
  });

  it("returns the url for a selectable field when prompt is unavailable", async () => {
    const result = await performShare(payload, {
      writeText: async () => {
        throw new Error("denied");
      },
    });
    expect(result).toEqual({ status: "manual", url: payload.url });
  });
});

describe("share buttons", () => {
  const originalError = console.error;

  beforeAll(() => {
    console.error = (...args: unknown[]) => {
      const message = args.map(String).join(" ");
      if (message.includes("useLayoutEffect does nothing on the server")) return;
      originalError(...(args as Parameters<typeof console.error>));
    };
  });

  afterAll(() => {
    console.error = originalError;
  });

  it("renders a labeled leaf-green control with a hidden share icon", () => {
    const html = renderToStaticMarkup(
      createElement(ShareButton, {
        label: "Share Vital Voice",
        testId: "share-app",
        payload: appShare(origin),
      }),
    );
    expect(html).toContain('data-testid="share-app"');
    expect(html).toContain('aria-label="Share Vital Voice"');
    expect(html).toContain('type="button"');
    expect(html).toContain("share-btn green");
    expect(html).toContain(">Share Vital Voice</span>");
    expect(html).toContain('class="share-glyph"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("Link copied");
  });

  it("renders an icon-only control with a 48px target and an accessible name", () => {
    const html = renderToStaticMarkup(
      createElement(ShareButton, {
        label: "Share join link",
        iconOnly: true,
        variant: "ghost",
        testId: "share-room",
        payload: () => roomShare(origin, code),
      }),
    );
    expect(html).toContain("share-icon-only");
    expect(html).toContain('aria-label="Share join link"');
    expect(html).toContain('title="Share join link"');
    expect(html).not.toContain(">Share join link</span>");
    const css = readFileSync(path.resolve("src/styles.css"), "utf8");
    expect(css).toContain(".share-btn.share-icon-only");
    expect(css).toMatch(/\.share-btn\.share-icon-only\s*\{[^}]*width:\s*48px/);
    expect(css).toMatch(/\.share-btn\.share-icon-only\s*\{[^}]*height:\s*48px/);
    expect(css).toContain("min-height: 48px");
  });

  it("places Share Vital Voice on the landing screen", () => {
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(Routes, null, createElement(Route, { path: "/", element: createElement(Landing) })),
      ),
    );
    expect(html).toContain('data-testid="share-app"');
    expect(html).toContain("Share Vital Voice");
    expect(html).toContain('data-testid="start-session"');
  });

  it("places Share join link beside the host QR and keeps the QR markup", () => {
    vi.stubGlobal("window", { location: { origin, protocol: "https:", host: "vital-voice.onrender.com" } });
    try {
      const html = renderToStaticMarkup(
        createElement(
          MemoryRouter,
          { initialEntries: [`/host/${code}`] },
          createElement(Routes, null, createElement(Route, { path: "/host/:code", element: createElement(HostStudio) })),
        ),
      );
      expect(html).toContain('data-testid="room-code"');
      expect(html).toContain(code);
      expect(html).toContain('class="qr skeleton"');
      expect(html).toContain('data-testid="share-join"');
      expect(html).toContain("Share join link");
      expect(html.indexOf('class="qr skeleton"')).toBeLessThan(html.indexOf('data-testid="share-join"'));
      expect(html).toContain("Copy Join Link");
      expect(html).toContain("Show QR on Stage");
      const source = readFileSync(path.resolve("src/pages/HostStudio.tsx"), "utf8");
      expect(source).toContain('data-testid="qr-image"');
      expect(source).toContain("qrDataUrl(joinUrl(code))");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("places a share icon on the language-room lobby and on a direct language room", () => {
    const routes = createElement(
      Routes,
      null,
      createElement(Route, { path: "/listen/:code/:lang", element: createElement(ListenPage) }),
      createElement(Route, { path: "/listen/:code", element: createElement(ListenPage) }),
    );
    const lobby = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: [`/listen/${code}`] }, routes),
    );
    expect(lobby).toContain('data-testid="language-lobby"');
    expect(lobby).toContain('data-testid="room-code"');
    expect(lobby).toContain(code);
    expect(lobby).toContain('data-testid="share-room"');
    expect(lobby).toContain("share-icon-only");
    expect(lobby).toContain('aria-label="Share join link"');

    const html = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: [`/listen/${code}?lang=hu`] }, routes),
    );
    expect(html).toContain('data-testid="room-code"');
    expect(html).toContain(code);
    expect(html).toContain('data-testid="share-room"');
    expect(html).toContain("share-icon-only");
    expect(html).toContain('aria-label="Share join link"');
    expect(html).toContain('data-testid="listen-start"');
  });
});
