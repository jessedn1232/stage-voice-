import { describe, expect, it } from "vitest";
import { LANGS } from "../shared/languages";
import { planListenerLine, type ListenerSegment } from "../shared/listener";

const segment: ListenerSegment = {
  sourceText: "Welcome to Vital Health.",
  translatedText: "Üdvözöljük a Vital Health rendezvényen.",
  sourceLang: "en",
  targetLang: "hu",
  audioUrl: "/api/audio/room",
};

describe("listener language", () => {
  it("plays the room translation when the listener picked that language", () => {
    expect(planListenerLine(segment, "hu")).toEqual({
      action: "use",
      text: segment.translatedText,
      audioUrl: "/api/audio/room",
    });
  });

  it("renders the original line for every other language, including the spoken one", () => {
    for (const lang of LANGS) {
      if (lang.code === "hu") continue;
      expect(planListenerLine(segment, lang.code)).toEqual({
        action: "render",
        text: segment.sourceText,
        sourceLang: "en",
        targetLang: lang.code,
      });
    }
  });
});
