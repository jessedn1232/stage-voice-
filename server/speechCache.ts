import type { TranslationEngine, VoiceEngine } from "../shared/engines";
import type { LangCode } from "../shared/languages";
import { normalizeGlossary } from "../shared/glossary";
import type { VoiceGender } from "../shared/voices";

export interface CachedTranslation {
  text: string;
  engine: TranslationEngine;
}

export interface CachedSpeech {
  audioUrl: string | null;
  voiceEngine: VoiceEngine;
}

export interface SpeechCache {
  translate(
    text: string,
    sourceLang: LangCode,
    targetLang: LangCode,
    glossary?: readonly string[],
  ): Promise<CachedTranslation>;
  speak(text: string, lang: LangCode, gender?: VoiceGender): Promise<CachedSpeech>;
}

interface SpeechCacheDeps {
  translate: (
    text: string,
    sourceLang: LangCode,
    targetLang: LangCode,
    glossary: readonly string[],
  ) => Promise<CachedTranslation>;
  speak: (text: string, lang: LangCode, gender: VoiceGender) => Promise<CachedSpeech>;
  maxText?: number;
  maxAudio?: number;
}

function remember<T>(map: Map<string, T>, key: string, value: T, max: number) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/**
 * One translation per line and language, and one audio file per line, language,
 * and voice. Concurrent listeners share the in-flight call.
 */
export function createSpeechCache(deps: SpeechCacheDeps): SpeechCache {
  const textCache = new Map<string, CachedTranslation>();
  const textFlight = new Map<string, Promise<CachedTranslation>>();
  const audioCache = new Map<string, CachedSpeech>();
  const audioFlight = new Map<string, Promise<CachedSpeech>>();
  const maxText = deps.maxText ?? 400;
  const maxAudio = deps.maxAudio ?? 200;

  async function share<T>(
    key: string,
    cache: Map<string, T>,
    flight: Map<string, Promise<T>>,
    max: number,
    keep: (value: T) => boolean,
    run: () => Promise<T>,
  ): Promise<T> {
    const hit = cache.get(key);
    if (hit) return hit;
    const pending = flight.get(key);
    if (pending) return pending;
    const job = run();
    flight.set(key, job);
    try {
      const value = await job;
      if (keep(value)) remember(cache, key, value, max);
      return value;
    } finally {
      flight.delete(key);
    }
  }

  return {
    translate(text, sourceLang, targetLang, glossary) {
      const clean = text.replace(/\s+/g, " ").trim();
      const terms = normalizeGlossary(glossary ? [...glossary] : undefined);
      const key = `${sourceLang}|${targetLang}|${terms.join("\u0001")}|${clean}`;
      return share(key, textCache, textFlight, maxText, () => true, () => deps.translate(clean, sourceLang, targetLang, terms));
    },
    speak(text, lang, gender = "female") {
      const clean = text.replace(/\s+/g, " ").trim();
      const key = `${lang}|${gender}|${clean}`;
      return share(
        key,
        audioCache,
        audioFlight,
        maxAudio,
        (value) => Boolean(value.audioUrl),
        () => deps.speak(clean, lang, gender),
      );
    },
  };
}
