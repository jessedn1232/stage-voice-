import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import {
  ZOOM_MUTE_CUE,
  defaultLanguageRooms,
  formatZoomChat,
  languageFromLocation,
  languageRoomCounts,
  languageRoomUrl,
  normalizeLanguageRooms,
} from "../shared/languageRooms";
import { LanguageLobby, LanguageRoomField } from "../src/components/LanguageRooms";
import { ListenPage } from "../src/pages/Listen";

function renderListen(entry: string) {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [entry] },
      createElement(
        Routes,
        null,
        createElement(Route, { path: "/listen/:code/:lang", element: createElement(ListenPage) }),
        createElement(Route, { path: "/listen/:code", element: createElement(ListenPage) }),
      ),
    ),
  );
}

describe("language rooms", () => {
  it("builds direct links, a lobby choice, and a one-line Zoom mute reminder", () => {
    expect(defaultLanguageRooms("en", "hu")).toEqual(["en", "hu", "fr", "es", "de", "ro"]);
    expect(defaultLanguageRooms("it", "pl")).toEqual(["en", "hu", "fr", "es", "de", "ro", "it", "pl"]);
    expect(normalizeLanguageRooms(["es", "nope"], "en", "hu")).toEqual(["en", "hu", "es"]);
    expect(languageRoomUrl("https://vital-voice.onrender.com/listen/vital-team", "hu")).toBe(
      "https://vital-voice.onrender.com/listen/vital-team?lang=hu",
    );
    expect(languageFromLocation("/listen/vital-team", "")).toBeNull();
    expect(languageFromLocation("/listen/vital-team", "?lang=fr")).toBe("fr");
    expect(languageFromLocation("/listen/vital-team/de", "")).toBe("de");
    expect(languageFromLocation("/listen/vital-team/de", "?lang=es")).toBe("es");
    expect(languageFromLocation("/listen/vital-team/nope", "")).toBeNull();

    const message = formatZoomChat("https://vital-voice.onrender.com/listen/vital-team", ["en", "hu", "es", "fr", "de", "ro"]);
    expect(message).toContain("https://vital-voice.onrender.com/listen/vital-team\n");
    expect(message).toContain("English: https://vital-voice.onrender.com/listen/vital-team?lang=en");
    expect(message).toContain("Hungarian (Magyar): https://vital-voice.onrender.com/listen/vital-team?lang=hu");
    expect(message).toContain("Spanish (Español): https://vital-voice.onrender.com/listen/vital-team?lang=es");
    expect(message).toContain("French (Français): https://vital-voice.onrender.com/listen/vital-team?lang=fr");
    expect(message).toContain("German (Deutsch): https://vital-voice.onrender.com/listen/vital-team?lang=de");
    expect(message).toContain("Romanian (Română): https://vital-voice.onrender.com/listen/vital-team?lang=ro");
    expect(message.split("\n").filter((line) => /mute zoom/i.test(line))).toHaveLength(1);
  });

  it("keeps a live count for every offered room as listeners move", () => {
    const offered = defaultLanguageRooms("en", "hu");
    expect(languageRoomCounts(offered, []).map((row) => row.count)).toEqual([0, 0, 0, 0, 0, 0]);
    const joined = languageRoomCounts(offered, [
      { lang: "es", count: 1 },
      { lang: "de", count: 2 },
    ]);
    expect(joined.find((row) => row.lang === "es")?.count).toBe(1);
    expect(joined.find((row) => row.lang === "de")?.count).toBe(2);
    expect(joined.find((row) => row.lang === "hu")?.count).toBe(0);
    const switched = languageRoomCounts(offered, [
      { lang: "fr", count: 1 },
      { lang: "de", count: 2 },
    ]);
    expect(switched.find((row) => row.lang === "es")?.count).toBe(0);
    expect(switched.find((row) => row.lang === "fr")?.count).toBe(1);
    const left = languageRoomCounts(offered, [{ lang: "fr", count: 1 }]);
    expect(left.find((row) => row.lang === "de")?.count).toBe(0);
    expect(languageRoomCounts(offered, [{ lang: "ja", count: 3 }]).at(-1)).toEqual({ lang: "ja", count: 3 });
  });

  it("shows the lobby until a language is chosen, and opens direct links in that room", () => {
    const lobby = renderListen("/listen/AB2345");
    expect(lobby).toContain('data-testid="language-lobby"');
    expect(lobby).toContain("Choose your language room");
    expect(lobby).toContain(ZOOM_MUTE_CUE);
    expect(lobby).toContain('data-testid="room-en"');
    expect(lobby).toContain('data-testid="room-hu"');
    expect(lobby).toContain('data-testid="room-es"');
    expect(lobby).toContain('data-testid="room-fr"');
    expect(lobby).toContain('data-testid="room-de"');
    expect(lobby).toContain('data-testid="room-ro"');
    expect(lobby).toContain("Hungarian");
    expect(lobby).toContain("Magyar");
    expect(lobby).toContain("Español");
    expect(lobby).toContain("Français");
    expect(lobby).toContain("Deutsch");
    expect(lobby).toContain("Română");
    expect(lobby).not.toContain('data-testid="listen-start"');

    const query = renderListen("/listen/AB2345?lang=fr");
    expect(query).toContain('data-testid="listen-view"');
    expect(query).toContain('data-testid="active-language-room"');
    expect(query).toContain("Français");
    expect(query).toContain('data-testid="switch-language-room"');
    expect(query).toContain(ZOOM_MUTE_CUE);
    expect(query).not.toContain('data-testid="language-lobby"');

    const route = renderListen("/listen/AB2345/de");
    expect(route).toContain("Deutsch");
    expect(route).toContain('data-testid="listen-view"');
    expect(route).not.toContain('data-testid="language-lobby"');
  });

  it("lets the host toggle extra rooms while the event pair stays on, with labels that wrap", () => {
    const html = renderToStaticMarkup(
      createElement(LanguageRoomField, {
        source: "en",
        target: "hu",
        selected: defaultLanguageRooms("en", "hu"),
        onToggle: () => undefined,
      }),
    );
    expect(html).toContain("Language rooms");
    expect(html).toContain("English, Hungarian, French +3");
    expect(html).toContain('data-testid="offer-en"');
    expect(html).toContain('disabled=""');
    expect(html).toContain("Hungarian");
    expect(html).toContain("Magyar");

    const lobby = renderToStaticMarkup(
      createElement(LanguageLobby, {
        code: "AB2345",
        languages: defaultLanguageRooms("en", "hu"),
        onPick: () => undefined,
      }),
    );
    expect(lobby).toContain("room-card-label");
    expect(lobby).not.toContain("ellipsis");

    const css = readFileSync(path.resolve("src/styles.css"), "utf8");
    expect(css).toMatch(/\.room-card\s*\{[^}]*min-height:\s*72px/);
    expect(css).toMatch(/\.room-card-label[\s\S]*?white-space:\s*normal/);
    expect(css).toMatch(/\.room-card-label[\s\S]*?overflow:\s*visible/);
    expect(css).not.toMatch(/\.room-card-label[\s\S]{0,240}ellipsis/);
  });
});
