import { describe, expect, it } from "vitest";
import { DEFAULT_GLOSSARY, normalizeGlossary, protectTerms, restoreTerms } from "../shared/glossary";

describe("glossary", () => {
  it("seeds Vital Health brand terms", () => {
    expect(normalizeGlossary()).toEqual([...DEFAULT_GLOSSARY]);
    expect(normalizeGlossary()).toEqual(
      expect.arrayContaining(["Vital Health", "VitalHealth Global", "Vital Sense", "Elite Pack", "Diamond"]),
    );
  });

  it("trims, dedupes, and drops unsafe tokens", () => {
    expect(normalizeGlossary(["  Elite Pack ", "elite pack", "", "A", "XHTERM00X", "ZGLOSSARY0Z", "Diamond"])).toEqual([
      "Elite Pack",
      "Diamond",
    ]);
  });

  it("protects longer phrases first and restores the original spelling", () => {
    const protectedText = protectTerms("The Elite Pack from Vital Health helps Diamond members.", [
      "Vital",
      "Vital Health",
      "Elite Pack",
      "Diamond",
    ]);
    expect(protectedText.text).not.toContain("Elite Pack");
    expect(protectedText.text).not.toContain("Vital Health");
    expect(protectedText.tokens[0]?.token.startsWith("Z")).toBe(true);
    expect(protectedText.text).toContain("ZGLOSSARY");
    const translated = protectedText.text.replace("helps", "segít");
    const restored = restoreTerms(translated, protectedText.tokens);
    expect(restored).toContain("Elite Pack");
    expect(restored).toContain("Vital Health");
    expect(restored).toContain("Diamond");
    expect(restored).toContain("segít");
    expect(restored).not.toContain("ZGLOSSARY");
  });

  it("drops a suffix a translator glued onto the placeholder", () => {
    const protectedText = protectTerms("Welcome Vital Health guests", ["Vital Health"]);
    const restored = restoreTerms(protectedText.text.replace(protectedText.tokens[0].token, `${protectedText.tokens[0].token}-et`), protectedText.tokens);
    expect(restored).toBe("Welcome Vital Health guests");
  });

  it("uses a consonant placeholder so Hungarian keeps the article a", () => {
    const protectedText = protectTerms("Welcome Vital Health guests", ["Vital Health"]);
    expect(protectedText.tokens[0]?.token).toBe("ZGLOSSARY0Z");
    const restored = restoreTerms(`Kérjük az ${protectedText.tokens[0]?.token} vendégeit`, protectedText.tokens);
    expect(restored).toBe("Kérjük a Vital Health vendégeit");
    const vowel = protectTerms("Try Elite Pack", ["Elite Pack"]);
    expect(restoreTerms(`az ${vowel.tokens[0]?.token}`, vowel.tokens)).toBe("az Elite Pack");
  });

  it("does not treat a longer word as the brand", () => {
    const protectedText = protectTerms("Vital Healthcare launched", ["Vital Health"]);
    expect(protectedText.text).toBe("Vital Healthcare launched");
    expect(protectedText.tokens).toHaveLength(0);
  });
});
