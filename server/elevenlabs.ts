import { withTimeout } from "./timeout";

type Env = NodeJS.ProcessEnv;

let cachedVoiceId: string | null = null;

async function resolveVoiceId(env: Env): Promise<string> {
  const configured = env.ELEVENLABS_VOICE_ID?.trim();
  if (configured) return configured;
  if (cachedVoiceId) return cachedVoiceId;
  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY is not set");
  const response = await withTimeout(
    fetch("https://api.elevenlabs.io/v1/voices", {
      headers: { "xi-api-key": apiKey },
    }),
    15000,
    "elevenlabs voices",
  );
  if (!response.ok) throw new Error(`elevenlabs voices ${response.status}`);
  const data = (await response.json()) as { voices?: { voice_id?: string; name?: string }[] };
  const voices = (data.voices ?? []).filter((voice) => voice.voice_id);
  const pick = voices.find((voice) => /multilingual/i.test(voice.name ?? "")) ?? voices[0];
  if (!pick?.voice_id) throw new Error("elevenlabs returned no voices");
  cachedVoiceId = pick.voice_id;
  return pick.voice_id;
}

export async function elevenSpeak(env: Env, text: string): Promise<Buffer> {
  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY is not set");
  const voiceId = await resolveVoiceId(env);
  const model = env.ELEVENLABS_MODEL?.trim() || "eleven_flash_v2_5";
  const response = await withTimeout(
    fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: model,
        voice_settings: { stability: 0.45, similarity_boost: 0.75 },
      }),
    }),
    25000,
    "elevenlabs speech",
  );
  if (!response.ok) throw new Error(`elevenlabs speech ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
