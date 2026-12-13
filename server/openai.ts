import type { LangCode } from "../shared/languages";
import { langLabel } from "../shared/languages";
import { withTimeout } from "./timeout";

type Env = NodeJS.ProcessEnv;

function key(env: Env): string {
  const value = env.OPENAI_API_KEY?.trim();
  if (!value) throw new Error("OPENAI_API_KEY is not set");
  return value;
}

export async function openaiComplete(env: Env, system: string, user: string): Promise<string> {
  const model = env.OPENAI_TRANSLATE_MODEL?.trim() || "gpt-4o-mini";
  const response = await withTimeout(
    fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key(env)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    }),
    20000,
    "translation",
  );
  if (!response.ok) throw new Error(`openai translate ${response.status}`);
  const data = (await response.json()) as {
    choices?: { message?: { content?: string | null } }[];
  };
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

export async function openaiSpeak(env: Env, text: string, lang: LangCode): Promise<Buffer> {
  const model = env.OPENAI_TTS_MODEL?.trim() || "gpt-4o-mini-tts";
  const voice = env.OPENAI_TTS_VOICE?.trim() || "nova";
  const instructions = `Speak as a calm live interpreter in ${langLabel(lang)}. Clear diction, natural pace, no extra words.`;

  const once = async (withInstructions: boolean) => {
    const payload: Record<string, string> = {
      model,
      voice,
      input: text,
      response_format: "mp3",
    };
    if (withInstructions) payload.instructions = instructions;
    return withTimeout(
      fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key(env)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }),
      25000,
      "speech",
    );
  };

  let response = await once(true);
  if (!response.ok && response.status === 400) response = await once(false);
  if (!response.ok) throw new Error(`openai speech ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function multipartBody(parts: { name: string; value?: string; filename?: string; type?: string; data?: Buffer }[]): {
  body: Buffer;
  contentType: string;
} {
  const boundary = `----stagevoice${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`));
    if (part.data) {
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename ?? "audio.webm"}"\r\n` +
            `Content-Type: ${part.type ?? "application/octet-stream"}\r\n\r\n`,
        ),
      );
      chunks.push(part.data);
      chunks.push(Buffer.from("\r\n"));
    } else {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value ?? ""}\r\n`));
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function transcribeWith(env: Env, audio: Buffer, mime: string, lang: LangCode, model: string): Promise<string> {
  const extension = mime.includes("mp4") ? "m4a" : mime.includes("wav") ? "wav" : "webm";
  const form = multipartBody([
    { name: "file", filename: `speech.${extension}`, type: mime || "application/octet-stream", data: audio },
    { name: "model", value: model },
    { name: "language", value: lang },
  ]);
  const response = await withTimeout(
    fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key(env)}`,
        "Content-Type": form.contentType,
      },
      body: new Uint8Array(form.body),
    }),
    30000,
    "transcription",
  );
  if (!response.ok) throw new Error(`openai transcribe ${response.status}`);
  const data = (await response.json()) as { text?: string };
  return data.text?.trim() ?? "";
}

export async function openaiTranscribe(env: Env, audio: Buffer, mime: string, lang: LangCode): Promise<string> {
  const model = env.OPENAI_TRANSCRIBE_MODEL?.trim() || "gpt-4o-mini-transcribe";
  try {
    return await transcribeWith(env, audio, mime, lang, model);
  } catch (error) {
    if (model === "whisper-1") throw error;
    return transcribeWith(env, audio, mime, lang, "whisper-1");
  }
}
