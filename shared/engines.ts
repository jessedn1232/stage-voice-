export type VoiceEngine = "openai" | "elevenlabs" | "browser";
export type TranslationEngine = "openai" | "offline";
export type VoiceLabel = "Neural AI Voice" | "Browser Fallback";

export interface EngineSelection {
  translationEngine: TranslationEngine;
  voiceEngine: VoiceEngine;
  voiceLabel: VoiceLabel;
  openai: boolean;
  elevenlabs: boolean;
}

export function selectEngines(input: {
  openai: boolean;
  elevenlabs: boolean;
  voiceProvider?: string;
}): EngineSelection {
  const prefer = (input.voiceProvider ?? "auto").toLowerCase();
  let voiceEngine: VoiceEngine = "browser";
  if (prefer === "elevenlabs" && input.elevenlabs) voiceEngine = "elevenlabs";
  else if (prefer === "openai" && input.openai) voiceEngine = "openai";
  else if (input.openai) voiceEngine = "openai";
  else if (input.elevenlabs) voiceEngine = "elevenlabs";

  return {
    translationEngine: input.openai ? "openai" : "offline",
    voiceEngine,
    voiceLabel: voiceEngine === "browser" ? "Browser Fallback" : "Neural AI Voice",
    openai: input.openai,
    elevenlabs: input.elevenlabs,
  };
}

export function enginesFromEnv(env: {
  OPENAI_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
  VOICE_PROVIDER?: string;
}): EngineSelection {
  return selectEngines({
    openai: Boolean(env.OPENAI_API_KEY?.trim()),
    elevenlabs: Boolean(env.ELEVENLABS_API_KEY?.trim()),
    voiceProvider: env.VOICE_PROVIDER,
  });
}
