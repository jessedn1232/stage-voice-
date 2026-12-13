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
    expect(normalizeGlossary(["  Elite Pack ", "elite pack", "", "A", "XHTERM00X", "Diamond"])).toEqual([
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
    expect(protectedText.text).toContain("XHTERM");
    const translated = protectedText.text.replace("helps", "segít");
    const restored = restoreTerms(translated, protectedText.tokens);
    expect(restored).toContain("Elite Pack");
    expect(restored).toContain("Vital Health");
    expect(restored).toContain("Diamond");
    expect(restored).toContain("segít");
    expect(restored).not.toContain("XHTERM");
  });

  it("drops a suffix a translator glued onto the placeholder", () => {
    const protectedText = protectTerms("Welcome Vital Health guests", ["Vital Health"]);
    const restored = restoreTerms(protectedText.text.replace(protectedText.tokens[0].token, `${protectedText.tokens[0].token}-et`), protectedText.tokens);
    expect(restored).toBe("Welcome Vital Health guests");
  });

  it("does not treat a longer word as the brand", () => {
    const protectedText = protectTerms("Vital Healthcare launched", ["Vital Health"]);
    expect(protectedText.text).toBe("Vital Healthcare launched");
    expect(protectedText.tokens).toHaveLength(0);
  });
});
