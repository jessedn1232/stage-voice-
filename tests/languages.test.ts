import { describe, expect, it } from "vitest";
import { LANGS, coercePair, flipPair, langDir, langNative, languageOptionLabel, languageSelectLabel, speechTag, translateCode } from "../shared/languages";

describe("supported languages", () => {
  it("offers sixteen languages with native names", () => {
    expect(LANGS.map((lang) => lang.code)).toEqual([
      "en", "hu", "fr", "es", "de", "ro", "it", "pt", "pl", "uk", "zh", "ru", "ja", "ko", "ar", "vi",
    ]);
    expect(LANGS.map((lang) => lang.label)).toEqual([
      "English", "Hungarian", "French", "Spanish", "German", "Romanian",
      "Italian", "Portuguese", "Polish", "Ukrainian", "Chinese", "Russian",
      "Japanese", "Korean", "Arabic", "Vietnamese",
    ]);
    expect(langNative("hu")).toBe("Magyar");
    expect(langNative("pt")).toBe("Português");
    expect(langNative("zh")).toBe("中文");
    expect(langNative("ar")).toBe("العربية");
    expect(langNative("ja")).toBe("日本語");
  });

  it("uses BCP-47 locales for speech recognition and browser voices", () => {
    expect(speechTag("en")).toBe("en-US");
    expect(speechTag("hu")).toBe("hu-HU");
    expect(speechTag("pt")).toBe("pt-BR");
    expect(speechTag("zh")).toBe("zh-CN");
    expect(speechTag("uk")).toBe("uk-UA");
    expect(speechTag("ar")).toBe("ar-SA");
    expect(speechTag("vi")).toBe("vi-VN");
    const prefixes = LANGS.map((lang) => speechTag(lang.code).slice(0, 2));
    expect(new Set(prefixes).size).toBe(LANGS.length);
  });

  it("labels every selector option with a flag, an English name, and the native name", () => {
    expect(languageOptionLabel("en")).toBe("🇺🇸 English");
    expect(languageOptionLabel("hu")).toBe("🇭🇺 Hungarian · Magyar");
    expect(languageOptionLabel("zh")).toBe("🇨🇳 Chinese · 中文");
    expect(languageOptionLabel("ar")).toBe("🇸🇦 Arabic · العربية");
  });

  it("uses a short select label so the closed control is not clipped", () => {
    for (const lang of LANGS) {
      const label = languageSelectLabel(lang.code);
      expect(label).toBe(`${lang.flag} ${lang.label}`);
      expect(label).not.toContain("·");
      expect([...label].length).toBeLessThanOrEqual(14);
    }
    expect(languageSelectLabel("hu")).toBe("🇭🇺 Hungarian");
    expect(languageSelectLabel("pt")).toBe("🇧🇷 Portuguese");
  });

  it("marks Arabic as right to left and sends Mandarin and Brazilian Portuguese codes", () => {
    expect(langDir("ar")).toBe("rtl");
    expect(langDir("en")).toBe("ltr");
    expect(langDir("hu")).toBe("ltr");
    expect(translateCode("zh")).toBe("zh-CN");
    expect(translateCode("pt")).toBe("pt-BR");
    expect(translateCode("hu")).toBe("hu");
  });

  it("flips and separates any pair", () => {
    expect(flipPair("fr", "ro")).toEqual(["ro", "fr"]);
    expect(flipPair("ja", "ar")).toEqual(["ar", "ja"]);
    expect(coercePair("fr", "fr", "target")).toEqual(["en", "fr"]);
    expect(coercePair("ro", "ro", "source")).toEqual(["ro", "en"]);
    expect(coercePair("de", "hu", "source")).toEqual(["de", "hu"]);
    expect(coercePair("zh", "zh", "target")).toEqual(["en", "zh"]);
  });
});
