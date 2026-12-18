import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { HOST_MIC_SUMMARY } from "../shared/tabAudio";
import { HostStudio } from "../src/pages/HostStudio";

describe("host studio flow", () => {
  it("shows three steps, a short capture line, and select labels that fit", () => {
    vi.stubGlobal("window", { location: { origin: "https://vital-voice.onrender.com", protocol: "https:", host: "vital-voice.onrender.com" } });
    try {
      const html = renderToStaticMarkup(
        createElement(
          MemoryRouter,
          { initialEntries: ["/host/AB2345"] },
          createElement(Routes, null, createElement(Route, { path: "/host/:code", element: createElement(HostStudio) })),
        ),
      );
      expect(html).toContain("Set up the event");
      expect(html).toContain("Invite the audience");
      expect(html).toContain("Go live");
      expect(html).toContain('aria-label="Hosting steps"');
      expect(html).toContain("Enable Microphone");
      expect(html).toContain('data-testid="mic-toggle"');
      expect(html).toContain('data-testid="zoom-chat-message"');
      expect(html).toContain("Copy Zoom chat links");
      expect(html).toContain("Language rooms");
      expect(html).toContain("?lang=hu");
      expect(html).toContain("?lang=ro");
      expect(html).toContain("Mute Zoom audio");
      expect(html).toContain('data-testid="lang-count-hu"');
      expect(html).toContain("Magyar");
      expect(html).toContain(HOST_MIC_SUMMARY);
      expect(html).toContain(">Help</summary>");
      expect(html).toContain("Read the Zoom guide");
      expect(html).not.toContain("Whisper Tiny");
      expect(html).not.toContain("40 MB");
      expect(html).not.toContain("Hungarian · Magyar");
      expect(html).toContain("🇭🇺 Hungarian");
      expect(html).toContain("Magyar");
      const helpAt = html.indexOf(">Help</summary>");
      const summaryAt = html.indexOf(HOST_MIC_SUMMARY);
      expect(summaryAt).toBeGreaterThan(-1);
      expect(helpAt).toBeGreaterThan(summaryAt);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses a two-column host layout from 1024px and keeps 44px targets", () => {
    const css = readFileSync(path.resolve("src/styles.css"), "utf8");
    expect(css).toContain("@media (min-width: 1024px)");
    expect(css).toContain(".studio.is-live");
    expect(css).toContain("grid-template-areas:");
    expect(css).toMatch(/\.help-disclosure summary\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/\.chips button\s*\{[^}]*width:\s*44px/);
    expect(css).toMatch(/\.btn\.go-live\s*\{[^}]*min-height:\s*72px/);
  });
});
