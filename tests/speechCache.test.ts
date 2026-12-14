import { describe, expect, it } from "vitest";
import { createSpeechCache } from "../server/speechCache";

describe("speech cache", () => {
  it("shares one translation and one voice render across concurrent listeners", async () => {
    let translations = 0;
    let speeches = 0;
    const cache = createSpeechCache({
      translate: async (text) => {
        translations += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { text: `hu:${text}`, engine: "google" };
      },
      speak: async (text, _lang, gender) => {
        speeches += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { audioUrl: `/api/audio/${gender}-${text}`, voiceEngine: "edge" };
      },
    });

    const [first, second] = await Promise.all([
      cache.translate("Welcome to Vital Health.", "en", "hu", ["Vital Health"]),
      cache.translate("Welcome to Vital Health.", "en", "hu", ["Vital Health"]),
    ]);
    expect(first.text).toBe(second.text);
    expect(translations).toBe(1);

    const [femaleA, femaleB, male] = await Promise.all([
      cache.speak(first.text, "hu", "female"),
      cache.speak(first.text, "hu", "female"),
      cache.speak(first.text, "hu", "male"),
    ]);
    expect(femaleA.audioUrl).toBe(femaleB.audioUrl);
    expect(male.audioUrl).not.toBe(femaleA.audioUrl);
    expect(speeches).toBe(2);
  });
});
