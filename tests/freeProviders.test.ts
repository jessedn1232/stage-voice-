import { describe, expect, it } from "vitest";
import { LANGS } from "../shared/languages";
import { translateFreeChain } from "../server/freeTranslate";
import { FREE_VOICES, freeVoicesCoverEveryLanguage, synthesizeFree } from "../server/freeVoice";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("free translation chain", () => {
  it("uses Google first and keeps the translated sentence", async () => {
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      expect(url).toContain("translate.googleapis.com");
      expect(url).toContain("sl=en");
      expect(url).toContain("tl=hu");
      return jsonResponse([[["Kérjük, üdvözölje XHTERM00X vendégeit.", "source"]]]);
    }) as typeof fetch;
    const result = await translateFreeChain("Please welcome XHTERM00X.", "en", "hu", fetchImpl);
    expect(result).toEqual({ text: "Kérjük, üdvözölje XHTERM00X vendégeit.", engine: "google" });
  });

  it("falls back to MyMemory when Google fails and ignores quota warnings", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("googleapis")) return new Response("no", { status: 503 });
      if (calls.filter((item) => item.includes("mymemory")).length === 1) {
        return jsonResponse({ responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS" } });
      }
      return jsonResponse({ responseData: { translatedText: "Bonjour Vital Health." } });
    }) as typeof fetch;
    await expect(translateFreeChain("Hello Vital Health.", "en", "fr", fetchImpl)).rejects.toThrow(/unavailable/);
    const recovered = await translateFreeChain("Hello Vital Health.", "en", "fr", (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      if (url.includes("googleapis")) throw new Error("offline");
      return jsonResponse({ responseData: { translatedText: "Bonjour Vital Health." } });
    }) as typeof fetch);
    expect(recovered).toEqual({ text: "Bonjour Vital Health.", engine: "mymemory" });
  });
});

describe("free neural voice", () => {
  it("has a neural voice for every supported language", () => {
    expect(freeVoicesCoverEveryLanguage()).toBe(true);
    for (const lang of LANGS) expect(FREE_VOICES[lang.code]).toMatch(/Neural$/);
    expect(FREE_VOICES.hu).toBe("hu-HU-NoemiNeural");
    expect(FREE_VOICES.en).toBe("en-US-AriaNeural");
  });

  it("uses Edge audio, then Google audio, and throws when both fail", async () => {
    const edge = await synthesizeFree("Sziasztok.", "hu", {
      edge: async () => Buffer.from("edge-mp3"),
      google: async () => Buffer.from("google-mp3"),
    });
    expect(edge).toEqual({ engine: "edge", audio: Buffer.from("edge-mp3") });

    const google = await synthesizeFree("Sziasztok.", "hu", {
      edge: async () => {
        throw new Error("edge down");
      },
      google: async () => Buffer.from("google-mp3"),
    });
    expect(google.engine).toBe("google");
    expect(google.audio.toString()).toBe("google-mp3");

    await expect(
      synthesizeFree("Sziasztok.", "hu", {
        edge: async () => {
          throw new Error("edge down");
        },
        google: async () => {
          throw new Error("google down");
        },
      }),
    ).rejects.toThrow(/google down|google voice/);
  });
});
