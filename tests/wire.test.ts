import { describe, expect, it } from "vitest";
import { defaultLanguageRooms } from "../shared/languageRooms";
import { reduceRoom } from "../shared/wire";
import type { RoomView, WireSegment } from "../shared/wire";

const segment: WireSegment = {
  id: "s1",
  sourceText: "Thank you.",
  translatedText: "Köszönöm.",
  sourceLang: "en",
  targetLang: "hu",
  createdAt: 1,
  voiceEngine: "browser",
  translationEngine: "offline",
  audioUrl: null,
};

const state: RoomView = {
  listenerCount: 1,
  byLanguage: [],
  questions: [],
  paused: false,
  sourceLang: "en",
  targetLang: "hu",
  glossary: ["Elite Pack"],
  languageRooms: defaultLanguageRooms("en", "hu"),
  segments: [],
  voiceEngine: "browser",
  translationEngine: "offline",
  voiceLabel: "Browser Fallback",
};

describe("room updates", () => {
  it("appends a broadcast once and keeps listener count and pause in sync", () => {
    const withLine = reduceRoom(state, { type: "segment", segment, listenerCount: 2 });
    expect(withLine?.segments).toHaveLength(1);
    expect(withLine?.listenerCount).toBe(2);
    const duplicate = reduceRoom(withLine, { type: "segment", segment, listenerCount: 2 });
    expect(duplicate?.segments).toHaveLength(1);
    const paused = reduceRoom(duplicate, { type: "control", paused: true });
    expect(paused?.paused).toBe(true);
    const flipped = reduceRoom(paused, {
      type: "config",
      sourceLang: "hu",
      targetLang: "en",
      glossary: ["Diamond"],
    });
    expect(flipped?.sourceLang).toBe("hu");
    expect(flipped?.glossary).toEqual(["Diamond"]);
    expect(flipped?.languageRooms).toEqual(defaultLanguageRooms("en", "hu"));
    const rooms = reduceRoom(flipped, {
      type: "config",
      sourceLang: "hu",
      targetLang: "en",
      glossary: ["Diamond"],
      languageRooms: ["hu", "en", "es"],
    });
    expect(rooms?.languageRooms).toEqual(["hu", "en", "es"]);
    const counted = reduceRoom(flipped, {
      type: "listeners",
      listenerCount: 3,
      byLanguage: [{ lang: "hu", count: 2 }, { lang: "ar", count: 1 }],
    });
    expect(counted?.listenerCount).toBe(3);
    expect(counted?.byLanguage).toEqual([
      { lang: "hu", count: 2 },
      { lang: "ar", count: 1 },
    ]);
    const asked = reduceRoom(counted, {
      type: "question",
      question: {
        id: "q1",
        text: "Bonjour",
        translatedText: "Hello",
        sourceLang: "fr",
        createdAt: 5,
        status: "open",
      },
    });
    expect(asked?.questions).toHaveLength(1);
    const answered = reduceRoom(asked, {
      type: "question",
      question: {
        id: "q1",
        text: "Bonjour",
        translatedText: "Hello",
        sourceLang: "fr",
        createdAt: 5,
        status: "answered",
      },
    });
    expect(answered?.questions[0]?.status).toBe("answered");
  });
});
