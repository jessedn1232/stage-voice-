import type { LangCode } from "../shared/languages";
import type { FreeTranslation } from "../shared/translate";

export interface MockProviderStats {
  translateCalls: number;
  ttsCalls: number;
  translateMs: number;
  ttsMs: number;
  audioBytes: number;
}

/**
 * Stubs the free translation and Edge/Google voice calls.
 * Counters increment once per actual provider invocation, so a shared
 * in-flight hear cache shows up as one call per language, not one per listener.
 */
export function createMockProviders(env: NodeJS.ProcessEnv) {
  const translateMs = nonNegative(env.VITAL_VOICE_MOCK_TRANSLATE_MS, 300);
  const ttsMs = nonNegative(env.VITAL_VOICE_MOCK_TTS_MS, 700);
  const audioBytes = Math.max(64, Math.floor(nonNegative(env.VITAL_VOICE_MOCK_AUDIO_BYTES, 32768)));
  let translateCalls = 0;
  let ttsCalls = 0;

  async function translate(text: string, source: LangCode, target: LangCode): Promise<FreeTranslation> {
    translateCalls += 1;
    await delay(translateMs);
    const body = text.replace(/\s+/g, " ").trim();
    return { text: `[${source}->${target}] ${body}`, engine: "google" };
  }

  async function speak(text: string, lang: LangCode, voice?: string): Promise<{ engine: "edge"; audio: Buffer }> {
    ttsCalls += 1;
    await delay(ttsMs);
    const audio = Buffer.alloc(audioBytes);
    audio[0] = 0xff;
    audio[1] = 0xfb;
    audio[2] = lang.charCodeAt(0);
    audio[3] = text.length & 0xff;
    audio[4] = (voice ?? "").length & 0xff;
    return { engine: "edge", audio };
  }

  return {
    translate,
    speak,
    stats(): MockProviderStats {
      return { translateCalls, ttsCalls, translateMs, ttsMs, audioBytes };
    },
  };
}

export function mockProvidersEnabled(env: NodeJS.ProcessEnv): boolean {
  const value = (env.VITAL_VOICE_MOCK ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

function nonNegative(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
