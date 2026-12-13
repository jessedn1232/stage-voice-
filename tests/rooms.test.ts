import { describe, expect, it } from "vitest";
import { createRoomStore, isRoomCode } from "../shared/rooms";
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
});
