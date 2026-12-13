import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { LangCode } from "../shared/languages";
import { LANGS } from "../shared/languages";
import { withTimeout } from "./timeout";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Neural voices used when no OpenAI or ElevenLabs key is configured. */
export const FREE_VOICES: Record<LangCode, string> = {
  en: "en-US-AriaNeural",
  hu: "hu-HU-NoemiNeural",
  fr: "fr-FR-DeniseNeural",
  es: "es-ES-ElviraNeural",
  de: "de-DE-KatjaNeural",
  ro: "ro-RO-AlinaNeural",
};

/**
 * Google Translate speech `tl` values. These six languages use ISO 639-1;
 * the browser fallback uses the BCP-47 tag from `speechTag` instead.
 */
export const GOOGLE_TTS_LANG: Record<LangCode, string> = {
  en: "en",
  hu: "hu",
  fr: "fr",
  es: "es",
  de: "de",
  ro: "ro",
};

export function googleTtsLang(lang: LangCode): string {
  return GOOGLE_TTS_LANG[lang];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function pieces(text: string, limit: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return [clean];
  const parts: string[] = [];
  let rest = clean;
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const breakAt = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "), window.lastIndexOf(", "), window.lastIndexOf(" "));
    const cut = breakAt > 40 ? breakAt + 1 : limit;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export async function edgeSpeak(text: string, lang: LangCode): Promise<Buffer> {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 8000, synthesisTimeoutMs: 12000 });
  try {
    await tts.setMetadata(FREE_VOICES[lang], OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(escapeXml(text.slice(0, 1200)));
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const audio = Buffer.concat(chunks);
    if (audio.length < 64) throw new Error("edge voice returned no audio");
    return audio;
  } finally {
    tts.close();
  }
}

export async function googleSpeak(text: string, lang: LangCode, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for (const part of pieces(text, 180)) {
    const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${googleTtsLang(lang)}&q=${encodeURIComponent(part)}`;
    const response = await withTimeout(
      fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Referer: "https://translate.google.com/" } }),
      8000,
      "google voice",
    );
    if (!response.ok) throw new Error(`google voice ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 64) throw new Error("google voice returned no audio");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

export async function synthesizeFree(
  text: string,
  lang: LangCode,
  overrides?: {
    edge?: (text: string, lang: LangCode) => Promise<Buffer>;
    google?: (text: string, lang: LangCode) => Promise<Buffer>;
  },
): Promise<{ engine: "edge" | "google"; audio: Buffer }> {
  const edge = overrides?.edge ?? edgeSpeak;
  const google = overrides?.google ?? googleSpeak;
  try {
    const audio = await withTimeout(edge(text, lang), 14000, "edge voice");
    return { engine: "edge", audio };
  } catch (error) {
    console.error(`[stagevoice] edge voice failed: ${error instanceof Error ? error.message : "error"}`);
  }
  const audio = await withTimeout(google(text, lang), 8000, "google voice");
  return { engine: "google", audio };
}

export function freeVoicesCoverEveryLanguage(): boolean {
  return LANGS.every((lang) => Boolean(FREE_VOICES[lang.code]));
}
