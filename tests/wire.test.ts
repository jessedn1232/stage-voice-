import { describe, expect, it } from "vitest";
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
  paused: false,
  sourceLang: "en",
  targetLang: "hu",
  glossary: ["Elite Pack"],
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
  });
});
