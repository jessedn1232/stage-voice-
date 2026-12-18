import { describe, expect, it } from "vitest";
import { createRoomStore, isCustomRoomCode, isRoomCode, normalizeRoomCode } from "../shared/rooms";
import type { WireSegment } from "../shared/wire";

function segment(id: string): WireSegment {
  return {
    id,
    sourceText: "Thank you.",
    translatedText: "Köszönöm.",
    sourceLang: "en",
    targetLang: "hu",
    createdAt: 1,
    voiceEngine: "browser",
    translationEngine: "offline",
    audioUrl: null,
  };
}

describe("rooms", () => {
  it("creates a short scannable code and defaults to English → Hungarian", () => {
    const store = createRoomStore();
    const room = store.create();
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(isRoomCode(room.code)).toBe(true);
    expect(room.sourceLang).toBe("en");
    expect(room.targetLang).toBe("hu");
    expect(room.glossary).toContain("Vital Sense");
    expect(room.listenerCount).toBe(0);
  });

  it("retries when a code collides", () => {
    const sequence = ["AAAAAA", "AAAAAA", "BBBBBB"];
    let index = 0;
    const store = createRoomStore({ code: () => sequence[index++] ?? "CCCCCC" });
    expect(store.create().code).toBe("AAAAAA");
    expect(store.create().code).toBe("BBBBBB");
  });

  it("counts listeners once, broadcasts segments in order, and expires stale rooms", () => {
    let clock = 0;
    const store = createRoomStore({ now: () => clock });
    const room = store.create();
    expect(store.addListener(room.code, "a")).toBe(1);
    expect(store.addListener(room.code, "a")).toBe(1);
    expect(store.addListener(room.code, "b")).toBe(2);
    expect(store.removeListener(room.code, "a")).toBe(1);
    expect(store.addSegment(room.code, segment("s1"))?.id).toBe("s1");
    expect(store.addSegment(room.code, segment("s2"))?.id).toBe("s2");
    expect(store.get(room.code)?.segments.map((item) => item.id)).toEqual(["s1", "s2"]);
    expect(store.setPaused(room.code, true)).toBe(true);
    expect(store.get(room.code)?.paused).toBe(true);

    clock = 12 * 60 * 60 * 1000 + 5;
    expect(store.get(room.code)).toBeNull();
  });

  it("normalizes one-time codes and permanent names", () => {
    expect(normalizeRoomCode(" ab23cd ")).toBe("AB23CD");
    expect(isRoomCode("AB23CD")).toBe(true);
    expect(isCustomRoomCode("AB23CD")).toBe(false);
    expect(normalizeRoomCode("Vital Team")).toBe("vital-team");
    expect(isCustomRoomCode("vital-team")).toBe(true);
    expect(isRoomCode("vital-team")).toBe(true);
    expect(isCustomRoomCode("a")).toBe(false);
    expect(normalizeRoomCode("bad--name")).toBe("bad-name");
    expect(isCustomRoomCode("---")).toBe(false);
  });

  it("reclaims a permanent room for the same host and refuses a second host", () => {
    const store = createRoomStore();
    const secret = "host-secret-vital-1";
    const opened = store.openCustom({ code: "vital-team", hostSecret: secret, sourceLang: "en", targetLang: "de" });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.reclaimed).toBe(false);
    expect(opened.room.code).toBe("vital-team");
    expect(opened.room.targetLang).toBe("de");

    const again = store.openCustom({ code: "Vital-Team", hostSecret: secret });
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.reclaimed).toBe(true);

    const other = store.openCustom({ code: "vital-team", hostSecret: "another-host-secret" });
    expect(other).toEqual({ ok: false, error: "conflict" });
    expect(store.openCustom({ code: "AB23CD", hostSecret: secret }).ok).toBe(false);
  });

  it("counts listeners by language and keeps a transcript after the live feed trims", () => {
    const store = createRoomStore();
    const room = store.create();
    expect(store.addListener(room.code, "a")).toBe(1);
    expect(store.setListenerLang(room.code, "a", "ar")).toEqual([{ lang: "ar", count: 1 }]);
    expect(store.addListener(room.code, "b")).toBe(2);
    expect(store.setListenerLang(room.code, "b", "ar")).toEqual([{ lang: "ar", count: 2 }]);
    store.addSegment(room.code, segment("s1"));
    expect(store.transcript(room.code)).toEqual([{ id: "s1", text: "Thank you.", lang: "en", createdAt: 1 }]);
  });

  it("rate limits questions per listener and caps length", () => {
    let clock = 1_000;
    const store = createRoomStore({ now: () => clock });
    const room = store.create();
    const listener = "listener-1";
    expect(store.reserveQuestion(room.code, listener, "")).toEqual({ ok: false, error: "empty" });
    expect(store.reserveQuestion(room.code, listener, "x".repeat(281))).toEqual({ ok: false, error: "length" });
    expect(store.reserveQuestion(room.code, listener, "How does Elite Pack work?")).toEqual({ ok: true });
    expect(store.reserveQuestion(room.code, listener, "Another one?")).toEqual({ ok: false, error: "rate" });
    clock += 16_000;
    expect(store.reserveQuestion(room.code, listener, "And now?")).toEqual({ ok: true });
    const saved = store.pushQuestion(room.code, {
      id: "q1",
      text: "How does Elite Pack work?",
      translatedText: "Hogyan működik az Elite Pack?",
      sourceLang: "en",
      createdAt: clock,
      status: "open",
    });
    expect(saved?.translatedText).toContain("Elite Pack");
    expect(store.setQuestionStatus(room.code, "q1", "answered")?.status).toBe("answered");
    expect(store.get(room.code)?.questions[0]?.status).toBe("answered");
  });

  it("offers language rooms and moves counts when listeners switch or leave", () => {
    const store = createRoomStore();
    expect(store.create().languageRooms).toEqual(["en", "hu", "fr", "es", "de", "ro"]);
    const room = store.create({ sourceLang: "it", targetLang: "pl" });
    expect(room.languageRooms).toEqual(["en", "hu", "fr", "es", "de", "ro", "it", "pl"]);
    expect(store.setLanguageRooms(room.code, ["es", "nope"])).toEqual(["es", "it", "pl"]);
    expect(store.setLanguages(room.code, "en", "hu")).toBe(true);
    expect(store.get(room.code)?.languageRooms).toEqual(["en", "hu", "es", "it", "pl"]);

    expect(store.addListener(room.code, "a")).toBe(1);
    expect(store.setListenerLang(room.code, "a", "es")).toEqual([{ lang: "es", count: 1 }]);
    expect(store.addListener(room.code, "b")).toBe(2);
    expect(store.setListenerLang(room.code, "b", "it")).toEqual([
      { lang: "es", count: 1 },
      { lang: "it", count: 1 },
    ]);
    expect(store.setListenerLang(room.code, "a", "hu")).toEqual([
      { lang: "hu", count: 1 },
      { lang: "it", count: 1 },
    ]);
    expect(store.setListenerLang(room.code, "a", null)).toEqual([{ lang: "it", count: 1 }]);
    expect(store.removeListener(room.code, "b")).toBe(1);
    expect(store.get(room.code)?.listenerCount).toBe(1);
    expect(store.get(room.code)?.byLanguage).toEqual([]);
  });
});
