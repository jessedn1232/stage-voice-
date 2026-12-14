import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { LangCode } from "../shared/languages";
import { LANGS } from "../shared/languages";
import type { VoiceGender } from "../shared/voices";
import { withTimeout } from "./timeout";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * Neural voices used when no OpenAI or ElevenLabs key is configured.
 * Names are the Edge read-aloud voices (female and male) for each locale.
 */
export const FREE_VOICES: Record<LangCode, { female: string; male: string }> = {
  en: { female: "en-US-AriaNeural", male: "en-US-GuyNeural" },
  hu: { female: "hu-HU-NoemiNeural", male: "hu-HU-TamasNeural" },
  fr: { female: "fr-FR-DeniseNeural", male: "fr-FR-HenriNeural" },
  es: { female: "es-ES-ElviraNeural", male: "es-ES-AlvaroNeural" },
  de: { female: "de-DE-KatjaNeural", male: "de-DE-ConradNeural" },
  ro: { female: "ro-RO-AlinaNeural", male: "ro-RO-EmilNeural" },
  it: { female: "it-IT-ElsaNeural", male: "it-IT-DiegoNeural" },
  pt: { female: "pt-BR-FranciscaNeural", male: "pt-BR-AntonioNeural" },
  pl: { female: "pl-PL-ZofiaNeural", male: "pl-PL-MarekNeural" },
  uk: { female: "uk-UA-PolinaNeural", male: "uk-UA-OstapNeural" },
  zh: { female: "zh-CN-XiaoxiaoNeural", male: "zh-CN-YunxiNeural" },
  ru: { female: "ru-RU-SvetlanaNeural", male: "ru-RU-DmitryNeural" },
  ja: { female: "ja-JP-NanamiNeural", male: "ja-JP-KeitaNeural" },
  ko: { female: "ko-KR-SunHiNeural", male: "ko-KR-InJoonNeural" },
  ar: { female: "ar-SA-ZariyahNeural", male: "ar-SA-HamedNeural" },
  vi: { female: "vi-VN-HoaiMyNeural", male: "vi-VN-NamMinhNeural" },
};

export function edgeVoice(lang: LangCode, gender: VoiceGender = "female"): string {
  return FREE_VOICES[lang][gender];
}

/**
 * Google Translate speech `tl` values. Portuguese is Brazilian and Chinese
 * is Mandarin. The browser fallback uses the BCP-47 tag from `speechTag`.
 */
export const GOOGLE_TTS_LANG: Record<LangCode, string> = {
  en: "en",
  hu: "hu",
  fr: "fr",
  es: "es",
  de: "de",
  ro: "ro",
  it: "it",
  pt: "pt-BR",
  pl: "pl",
  uk: "uk",
  zh: "zh-CN",
  ru: "ru",
  ja: "ja",
  ko: "ko",
  ar: "ar",
  vi: "vi",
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

export async function edgeSpeak(text: string, lang: LangCode, voice = edgeVoice(lang)): Promise<Buffer> {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 8000, synthesisTimeoutMs: 12000 });
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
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
    voice?: string;
  },
): Promise<{ engine: "edge" | "google"; audio: Buffer }> {
  const voice = overrides?.voice ?? edgeVoice(lang);
  const edge = overrides?.edge ?? ((value: string, language: LangCode) => edgeSpeak(value, language, voice));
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
  return LANGS.every((lang) => Boolean(FREE_VOICES[lang.code]?.female && FREE_VOICES[lang.code]?.male));
}
