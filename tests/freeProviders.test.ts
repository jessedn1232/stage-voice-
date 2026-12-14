import { describe, expect, it } from "vitest";
import { LANGS, translateCode } from "../shared/languages";
import { translateFreeChain } from "../server/freeTranslate";
import { FREE_VOICES, freeVoicesCoverEveryLanguage, googleSpeak, googleTtsLang, synthesizeFree } from "../server/freeVoice";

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

  it("asks Google, then MyMemory, for every supported pair", async () => {
    for (const source of LANGS) {
      for (const target of LANGS) {
        if (source.code === target.code) continue;
        const google = (async (input: Parameters<typeof fetch>[0]) => {
          const url = String(input);
          expect(url).toContain(`sl=${translateCode(source.code)}`);
          expect(url).toContain(`tl=${translateCode(target.code)}`);
          return jsonResponse([[["translated", "source"]]]);
        }) as typeof fetch;
        await expect(translateFreeChain("Hello Vital Health.", source.code, target.code, google)).resolves.toEqual({
          text: "translated",
          engine: "google",
        });

        const memory = (async (input: Parameters<typeof fetch>[0]) => {
          const url = String(input);
          if (url.includes("googleapis")) return new Response("no", { status: 503 });
          expect(url).toContain(`langpair=${translateCode(source.code)}|${translateCode(target.code)}`);
          return jsonResponse({ responseData: { translatedText: `${target.code} line` } });
        }) as typeof fetch;
        await expect(translateFreeChain("Hello Vital Health.", source.code, target.code, memory)).resolves.toEqual({
          text: `${target.code} line`,
          engine: "mymemory",
        });
      }
    }
  });
});

describe("free neural voice", () => {
  it("has a neural voice for every supported language", () => {
    expect(freeVoicesCoverEveryLanguage()).toBe(true);
    expect(FREE_VOICES.en).toEqual({ female: "en-US-AriaNeural", male: "en-US-GuyNeural" });
    expect(FREE_VOICES.hu).toEqual({ female: "hu-HU-NoemiNeural", male: "hu-HU-TamasNeural" });
    expect(FREE_VOICES.pt).toEqual({ female: "pt-BR-FranciscaNeural", male: "pt-BR-AntonioNeural" });
    expect(FREE_VOICES.zh).toEqual({ female: "zh-CN-XiaoxiaoNeural", male: "zh-CN-YunxiNeural" });
    expect(FREE_VOICES.ar).toEqual({ female: "ar-SA-ZariyahNeural", male: "ar-SA-HamedNeural" });
    expect(FREE_VOICES.ja).toEqual({ female: "ja-JP-NanamiNeural", male: "ja-JP-KeitaNeural" });
    for (const lang of LANGS) {
      expect(FREE_VOICES[lang.code].female.startsWith(lang.tag)).toBe(true);
      expect(FREE_VOICES[lang.code].male.startsWith(lang.tag)).toBe(true);
      expect(FREE_VOICES[lang.code].female).not.toBe(FREE_VOICES[lang.code].male);
    }
    for (const lang of LANGS) {
      const expected = lang.code === "zh" ? "zh-CN" : lang.code === "pt" ? "pt-BR" : lang.code;
      expect(googleTtsLang(lang.code)).toBe(expected);
    }
  });

  it("requests Google speech with the matching language code", async () => {
    for (const lang of LANGS) {
      let called = "";
      const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
        called = String(input);
        return new Response(new Uint8Array(80));
      }) as typeof fetch;
      const audio = await googleSpeak("Hello Vital Health.", lang.code, fetchImpl);
      expect(called).toContain(`tl=${googleTtsLang(lang.code)}`);
      expect(audio.length).toBeGreaterThanOrEqual(64);
    }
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
