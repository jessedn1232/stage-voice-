import { describe, expect, it } from "vitest";
import { LANGS } from "../shared/languages";
import { PHRASES, demoPhrase, lookupPhrase, phraseKeyCounts } from "../shared/phrasebook";
import { buildSystemPrompt, translateText } from "../shared/translate";
import { coercePair, flipPair } from "../shared/languages";

describe("translation", () => {
  it("translates the demo phrase offline and keeps every brand term", () => {
    expect(lookupPhrase("Thank you!", "en", "hu")).toBe("Köszönöm.");
    expect(demoPhrase("hu")).toContain("Vital Health");
    expect(demoPhrase("hu")).toContain("Vital Sense");
    expect(demoPhrase("hu")).toContain("Elite Pack");
    expect(demoPhrase("hu")).toContain("Diamond");
    expect(demoPhrase("hu")).toContain("VitalHealth Global");
    expect(lookupPhrase(demoPhrase("hu"), "hu", "en")).toBe(demoPhrase("en"));
    expect(lookupPhrase(demoPhrase("en"), "en", "de")).toContain("Vital Sense");
  });

  it("keeps phrasebook keys unique in every language", () => {
    const counts = phraseKeyCounts();
    for (const lang of LANGS) expect(counts[lang.code]).toBe(PHRASES.length);
  });

  it("preserves Vital Health glossary terms in every language pair", () => {
    const terms = ["Vital Health", "VitalHealth Global", "Vital Sense", "Elite Pack", "Diamond"];
    for (const source of LANGS) {
      for (const term of terms) expect(demoPhrase(source.code)).toContain(term);
      for (const target of LANGS) {
        expect(lookupPhrase(demoPhrase(source.code), source.code, target.code)).toBe(demoPhrase(target.code));
      }
    }
  });

  it("uses the phrasebook without a key and refuses free speech", async () => {
    const known = await translateText({
      text: demoPhrase("en"),
      sourceLang: "en",
      targetLang: "hu",
      mode: "offline",
    });
    expect(known.ok).toBe(true);
    if (known.ok) expect(known.text).toBe(demoPhrase("hu"));
    const unknown = await translateText({
      text: "The quarterly forecast changed overnight.",
      sourceLang: "en",
      targetLang: "hu",
      mode: "offline",
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error).toBe("needs-neural");
  });

  it("restores glossary tokens after neural translation", async () => {
    const result = await translateText({
      text: "The Elite Pack helps Diamond members of Vital Health.",
      sourceLang: "en",
      targetLang: "hu",
      glossary: ["Elite Pack", "Diamond", "Vital Health"],
      mode: "openai",
      complete: async (_system, user) => `"${user.replace("helps", "segít")}"`,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.engine).toBe("openai");
      expect(result.text).toContain("Elite Pack");
      expect(result.text).toContain("Diamond");
      expect(result.text).toContain("Vital Health");
      expect(result.text).toContain("segít");
      expect(result.text).not.toContain("ZGLOSSARY");
      expect(result.text.startsWith('"')).toBe(false);
    }
  });

  it("translates free speech through an injected provider and keeps brand spelling", async () => {
    const result = await translateText({
      text: "Please welcome Vital Health and try Vital Sense tonight.",
      sourceLang: "en",
      targetLang: "hu",
      glossary: ["Vital Health", "Vital Sense"],
      mode: "free",
      freeTranslate: async (text) => ({
        text: text
          .replace(/ZGLOSSARY\d+Z/g, (token) => `${token}-et`)
          .replace("Please welcome", "Kérjük, üdvözölje")
          .replace("and try", "és próbálja ki")
          .replace("tonight.", "ma este."),
        engine: "google",
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.engine).toBe("google");
      expect(result.text).toContain("Vital Health");
      expect(result.text).toContain("Vital Sense");
      expect(result.text).not.toContain("ZGLOSSARY");
      expect(result.text).not.toContain("OPENAI_API_KEY");
    }
  });

  it("uses the phrasebook when free translation is offline, and does not ask for an API key", async () => {
    const known = await translateText({
      text: demoPhrase("en"),
      sourceLang: "en",
      targetLang: "hu",
      mode: "free",
      freeTranslate: async () => {
        throw new Error("offline");
      },
    });
    expect(known.ok).toBe(true);
    if (known.ok) expect(known.text).toBe(demoPhrase("hu"));
    const unknown = await translateText({
      text: "The quarterly forecast changed overnight.",
      sourceLang: "en",
      targetLang: "hu",
      mode: "free",
      freeTranslate: async () => {
        throw new Error("offline");
      },
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.error).toBe("failed");
      expect(unknown.message).not.toContain("OPENAI_API_KEY");
    }
  });

  it("tells the model to preserve placeholder tokens", () => {
    const prompt = buildSystemPrompt("en", "hu", ["XHTERM00X"]);
    expect(prompt).toContain("Hungarian");
    expect(prompt).toContain("XHTERM00X");
  });

  it("flips a language pair without collapsing it", () => {
    expect(flipPair("en", "hu")).toEqual(["hu", "en"]);
    expect(coercePair("hu", "hu", "source")).toEqual(["hu", "en"]);
  });
});
