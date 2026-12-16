import type { LangCode } from "./languages";
import { createVadState, vadStep, type VadConfig, type VadEvent } from "./vad";

/**
 * The host microphone uses the browser speech recognizer, which can only hear
 * the system input. Zoom tab audio is a different path: Chrome shares a tab
 * with getDisplayMedia, and a free on-device Whisper model transcribes it.
 * Nothing on this path calls a paid API.
 */
export type AudioSource = "mic" | "tab";

export type CaptureRoute = "browser" | "neural" | "tab";

export const WHISPER_MODEL_ID = "onnx-community/whisper-tiny";
export const WHISPER_SAMPLE_RATE = 16_000;

export const TAB_HEARING = "Hearing the shared tab…";
export const TAB_TRANSCRIBING = "Transcribing the shared tab…";
export const TAB_MODEL_READY = "Speech model ready.";
export const TAB_MODEL_WAITING = "Downloading the speech model… words spoken until it finishes are not translated.";
export const TAB_BACKLOG = "The on-device model is still catching up. Pause a moment so the next phrase can be translated.";

export const TAB_AUDIO_MISSING =
  "No audio track was shared. Choose the Zoom tab again and tick “Share tab audio”. On Windows, sharing the whole screen needs “Share system audio”. Vital Voice cannot hear the meeting without that checkbox.";

export const TAB_AUDIO_ENDED = "Sharing stopped, so Zoom audio stopped. Share the Zoom tab again to continue.";

export const TAB_AUDIO_LIMIT =
  "Zoom / tab audio uses a free on-device model (Whisper Tiny, about 40 MB the first time) in Chrome or Edge. It does not use a paid API. Phrases show up after a short pause, not word by word like the microphone, and a slower computer adds more delay. If the level meter stays empty, share again and tick Share tab audio. Pause stops the share — share the Zoom tab again after you resume. Safari and Firefox cannot share tab audio.";

/** One plain line on the host page. Longer notes stay behind Help. */
export const HOST_MIC_SUMMARY = "Speak into the microphone. Everyone in the room hears the translation.";
export const HOST_NEURAL_SUMMARY = "The microphone you choose is translated for everyone in the room.";
export const HOST_TAB_SUMMARY = "Share the Zoom tab and everyone in the room hears the translation.";

export const HOST_MIC_HELP =
  "Your browser listens as you speak. Words appear here, then go out as a translation. You can also type a line, and that works with the microphone off.";

export const HOST_NEURAL_HELP =
  "The microphone, audio interface, or Zoom device you pick is transcribed, then translated for the room. Typed lines work with the microphone off.";

/** Short line for the host, and the longer note that belongs behind Help. */
export function hostCaptureCopy(source: AudioSource, mode: "neural" | "browser"): { summary: string; help: string } {
  if (source === "tab") return { summary: HOST_TAB_SUMMARY, help: TAB_AUDIO_LIMIT };
  if (mode === "neural") return { summary: HOST_NEURAL_SUMMARY, help: HOST_NEURAL_HELP };
  return { summary: HOST_MIC_SUMMARY, help: HOST_MIC_HELP };
}

/** Slightly more sensitive than a close mic, and cut after a short pause so translation can start. */
export const TAB_VAD: VadConfig = {
  startRms: 0.02,
  stopRms: 0.012,
  minSpeechMs: 360,
  silenceMs: 680,
  maxSpeechMs: 8000,
};

const WHISPER_LANGUAGE: Record<LangCode, string> = {
  en: "english",
  hu: "hungarian",
  fr: "french",
  es: "spanish",
  de: "german",
  ro: "romanian",
  it: "italian",
  pt: "portuguese",
  pl: "polish",
  uk: "ukrainian",
  zh: "chinese",
  ru: "russian",
  ja: "japanese",
  ko: "korean",
  ar: "arabic",
  vi: "vietnamese",
};

const WHISPER_FILLER = new Set([
  "thanks for watching",
  "thank you for watching",
  "thanks for watching please subscribe",
  "please subscribe",
  "subscribe",
  "subtitles by the amara.org community",
  "amara.org",
  "you",
  "music",
  "applause",
  "silence",
  "blank audio",
]);

export type TabAudioSupport = "ok" | "firefox" | "safari" | "mobile" | "other";

export function tabAudioSupport(userAgent: string): TabAudioSupport {
  const ua = userAgent || "";
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return "mobile";
  if (/Firefox|FxiOS/i.test(ua)) return "firefox";
  const chromium = /Chrome|Chromium|Edg\/|OPR\/|CriOS/i.test(ua);
  if (/Safari/i.test(ua) && !chromium) return "safari";
  if (chromium) return "ok";
  return "other";
}

export function tabAudioSupported(userAgent: string): boolean {
  return tabAudioSupport(userAgent) === "ok";
}

export function tabAudioBlockedMessage(kind: Exclude<TabAudioSupport, "ok">): string {
  switch (kind) {
    case "firefox":
      return "Firefox cannot share tab audio. Open this host page in Chrome or Edge, or use the microphone.";
    case "safari":
      return "Safari cannot share tab audio. Open this host page in Chrome or Edge, or use the microphone.";
    case "mobile":
      return "Zoom / tab audio needs Chrome or Edge on a computer. Use the microphone on this device, or open the host page on a computer.";
    default:
      return "This browser cannot share tab audio. Use Chrome or Edge on a computer, or switch to the microphone.";
  }
}

/** Chrome only offers “Share tab audio” when video is requested as well. */
export function tabDisplayMediaConstraints(): { audio: true; video: true } {
  return { audio: true, video: true };
}

export function countLiveAudioTracks(tracks: { kind: string; readyState?: string; enabled?: boolean }[]): number {
  return tracks.filter((track) => track.kind === "audio" && track.readyState !== "ended" && track.enabled !== false).length;
}

export function missingTabAudio(audioTracks: number): boolean {
  return audioTracks < 1;
}

/** Stop sharing ends every track. The ended event is not always delivered. */
export function shareTracksEnded(tracks: { readyState?: string }[]): boolean {
  return tracks.length > 0 && tracks.every((track) => track.readyState === "ended");
}

export function tabShareErrorMessage(name: string): string {
  if (name === "NotAllowedError" || name === "AbortError") {
    return "Share was cancelled, so Zoom audio did not start.";
  }
  if (name === "NotSupportedError" || name === "NotFoundError") {
    return tabAudioBlockedMessage("other");
  }
  return "Could not share tab audio. Use Chrome or Edge, pick the Zoom tab, and tick Share tab audio.";
}

export function whisperLoadError(raw: string): string {
  if (/fetch|network|failed to|offline|timeout/i.test(raw)) {
    return "The free speech model could not download. Check the connection and try again. The microphone still works.";
  }
  return "The free speech model could not load. The microphone still works.";
}

export function whisperLanguage(code: LangCode): string {
  return WHISPER_LANGUAGE[code];
}

export function whisperProgressLabel(status: string, progress?: number): string | null {
  if ((status === "progress_total" || status === "progress") && typeof progress === "number" && Number.isFinite(progress)) {
    return `Downloading the free speech model… ${Math.round(progress)}%`;
  }
  return null;
}

/**
 * Microphone stays on the existing recognizer or neural upload.
 * Tab audio never uploads a clip to a paid transcription API.
 */
export function captureRoute(source: AudioSource, mode: "neural" | "browser"): CaptureRoute {
  if (source === "tab") return "tab";
  return mode === "neural" ? "neural" : "browser";
}

export function zoomChatMessage(listenUrl: string): string {
  return [
    "Hear this meeting in your language with Vital Voice:",
    listenUrl,
    "Open the link on your phone, pick your language, use earbuds, and turn the Zoom volume down.",
  ].join("\n");
}

export function normalizeWhisperText(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  const key = cleaned
    .toLowerCase()
    .replace(/[.!?,…]+$/g, "")
    .trim();
  if (!key || WHISPER_FILLER.has(key)) return "";
  return cleaned;
}

export function mergeFloat32(chunks: Float32Array[]): Float32Array {
  let length = 0;
  for (const chunk of chunks) length += chunk.length;
  const merged = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/** Always copies. Audio callback buffers are reused by the browser. */
export function downmixChannels(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array();
  const length = channels[0]?.length ?? 0;
  const out = new Float32Array(length);
  const scale = 1 / channels.length;
  for (const channel of channels) {
    const count = Math.min(length, channel.length);
    for (let index = 0; index < count; index += 1) out[index] += channel[index] * scale;
  }
  return out;
}

export function rmsFloat(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

export function levelFromRms(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  return Math.min(1, rms * 8);
}

export function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (input.length === 0 || fromRate === toRate || fromRate <= 0 || toRate <= 0) return input;
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(length);
  const last = input.length - 1;
  for (let index = 0; index < length; index += 1) {
    const position = index * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, last);
    const fraction = position - left;
    out[index] = input[left] * (1 - fraction) + input[right] * fraction;
  }
  return out;
}

export function shouldTranscribe(sampleCount: number, sampleRate = WHISPER_SAMPLE_RATE, minMs = 320): boolean {
  if (sampleRate <= 0 || sampleCount <= 0) return false;
  return sampleCount >= Math.round((sampleRate * minMs) / 1000);
}

export interface PhraseCut {
  samples: Float32Array;
  event: Extract<VadEvent, "end" | "force-end">;
}

export interface TabPhrasePush {
  hearing: boolean;
  cut: PhraseCut | null;
}

export function createTabPhraseBuffer(sampleRate: number, prerollMs = 280) {
  let vad = createVadState();
  let rolling: Float32Array[] = [];
  let rollingCount = 0;
  const prerollSamples = Math.max(1, Math.round((Math.max(sampleRate, 1) * prerollMs) / 1000));
  let speech: Float32Array[] | null = null;

  const trimRoll = () => {
    while (rollingCount > prerollSamples && rolling.length > 1) {
      const removed = rolling.shift();
      if (!removed) break;
      rollingCount -= removed.length;
    }
  };

  return {
    push(frame: Float32Array, rms: number, now: number): TabPhrasePush {
      const step = vadStep(vad, rms, now, TAB_VAD);
      vad = step.state;
      let cut: PhraseCut | null = null;

      if (step.event === "start") {
        speech = rolling;
        rolling = [];
        rollingCount = 0;
        speech.push(frame);
      } else if (speech) {
        speech.push(frame);
        if (step.event === "end" || step.event === "force-end") {
          cut = { samples: mergeFloat32(speech), event: step.event };
          speech = null;
        } else if (step.event === "cancel") {
          speech = null;
        }
      } else {
        rolling.push(frame);
        rollingCount += frame.length;
        trimRoll();
      }

      return { hearing: speech !== null, cut };
    },
    reset() {
      vad = createVadState();
      rolling = [];
      rollingCount = 0;
      speech = null;
    },
  };
}

export type WhisperWorkerIn =
  | { type: "load" }
  | { type: "transcribe"; id: number; audio: Float32Array; language: string };

export type WhisperWorkerOut =
  | { type: "progress"; detail: string }
  | { type: "ready" }
  | { type: "result"; id: number; text: string }
  | { type: "error"; id?: number; message: string };
