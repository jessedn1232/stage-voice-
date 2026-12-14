import { describe, expect, it } from "vitest";
import { LANGS } from "../shared/languages";
import { listenerStatusNote, planListenerLine, type ListenerSegment } from "../shared/listener";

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
    expect(planListenerLine(segment, "hu", "female").action).toBe("use");
    expect(planListenerLine(segment, "hu", "male")).toEqual({
      action: "render",
      text: segment.sourceText,
      sourceLang: "en",
      targetLang: "hu",
    });
  });

  it("renders the original line when the listener picks the speaker's language", () => {
    expect(planListenerLine(segment, "en")).toEqual({
      action: "render",
      text: segment.sourceText,
      sourceLang: "en",
      targetLang: "en",
    });
    expect(listenerStatusNote("en", "en")).toBe("Speaker is already using this language.");
  });

  it("tells a listener they hear only the translated voice", () => {
    expect(listenerStatusNote("en", "hu")).toBe(
      "You hear only the translated voice in Magyar. Never the original.",
    );
    expect(listenerStatusNote("en", "fr")).toBe(
      "You hear only the translated voice in Français. Never the original.",
    );
    expect(listenerStatusNote("de", "ro")).toBe(
      "You hear only the translated voice in Română. Never the original.",
    );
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
