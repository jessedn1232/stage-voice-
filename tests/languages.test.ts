import { describe, expect, it } from "vitest";
import { LANGS, coercePair, flipPair, langNative, languageOptionLabel, speechTag } from "../shared/languages";

describe("supported languages", () => {
  it("offers English, Hungarian, French, Spanish, German, and Romanian", () => {
    expect(LANGS.map((lang) => lang.code)).toEqual(["en", "hu", "fr", "es", "de", "ro"]);
    expect(LANGS.map((lang) => lang.label)).toEqual(["English", "Hungarian", "French", "Spanish", "German", "Romanian"]);
    expect(LANGS.map((lang) => lang.short)).toEqual(["EN", "HU", "FR", "ES", "DE", "RO"]);
    expect(LANGS.map((lang) => langNative(lang.code))).toEqual([
      "English",
      "Magyar",
      "Français",
      "Español",
      "Deutsch",
      "Română",
    ]);
  });

  it("uses BCP-47 locales for speech recognition and browser voices", () => {
    expect(LANGS.map((lang) => speechTag(lang.code))).toEqual(["en-US", "hu-HU", "fr-FR", "es-ES", "de-DE", "ro-RO"]);
    const prefixes = LANGS.map((lang) => speechTag(lang.code).slice(0, 2));
    expect(new Set(prefixes).size).toBe(LANGS.length);
  });

  it("labels every selector option with a flag and a name", () => {
    expect(LANGS.map((lang) => languageOptionLabel(lang.code))).toEqual([
      "🇺🇸 English",
      "🇭🇺 Hungarian",
      "🇫🇷 French",
      "🇪🇸 Spanish",
      "🇩🇪 German",
      "🇷🇴 Romanian",
    ]);
  });

  it("flips and separates any pair among the six languages", () => {
    expect(flipPair("fr", "ro")).toEqual(["ro", "fr"]);
    expect(flipPair("es", "de")).toEqual(["de", "es"]);
    expect(coercePair("fr", "fr", "target")).toEqual(["en", "fr"]);
    expect(coercePair("ro", "ro", "source")).toEqual(["ro", "en"]);
    expect(coercePair("de", "hu", "source")).toEqual(["de", "hu"]);
  });
});
