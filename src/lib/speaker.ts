import { speechTag, type LangCode } from "@shared/languages";
import { clampVolume, gainFromControls, parseStoredMuted, parseStoredVolume, MUTE_KEY, VOLUME_KEY } from "./playbackLevel";

export interface SpokenLine {
  id: string;
  text: string;
  lang: LangCode;
  audioUrl: string | null;
}

export const AUDIO_BLOCKED = "Audio blocked by browser — tap Replay to play";

const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

let sharedContext: AudioContext | null = null;
let sharedElement: HTMLAudioElement | null = null;
let activeSource: AudioBufferSourceNode | null = null;
let gainNode: GainNode | null = null;
let playGeneration = 0;
let primeId = 0;
let levelVolume = 100;
let levelMuted = false;

function restorePlaybackLevel(): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    levelVolume = parseStoredVolume(storage.getItem(VOLUME_KEY));
    levelMuted = parseStoredMuted(storage.getItem(MUTE_KEY));
  } catch {
    /* private mode */
  }
}

restorePlaybackLevel();

export function playbackGain(): number {
  return gainFromControls(levelVolume, levelMuted);
}

export function readPlaybackLevel(): { volume: number; muted: boolean; gain: number } {
  return { volume: levelVolume, muted: levelMuted, gain: playbackGain() };
}

function applyElementLevel(audio: HTMLAudioElement): void {
  const gain = playbackGain();
  try {
    audio.volume = gain;
  } catch {
    /* iOS Safari ignores HTMLMediaElement.volume */
  }
  audio.muted = levelMuted || gain === 0;
}

/**
 * Decoded clips play through this GainNode so the slider works on iOS, where
 * element.volume is ignored. The unlock tap in unlockAudioSync stays wired
 * straight to the destination: a silent GainNode would not count as an unlock.
 */
function outputNode(context: AudioContext): AudioNode {
  if (gainNode && gainNode.context !== context) {
    try {
      gainNode.disconnect();
    } catch {
      /* already disconnected */
    }
    gainNode = null;
  }
  if (!gainNode) {
    try {
      const node = context.createGain();
      node.gain.value = playbackGain();
      node.connect(context.destination);
      gainNode = node;
    } catch {
      return context.destination;
    }
  }
  return gainNode;
}

export function applyPlaybackLevel(volume: number, muted: boolean): void {
  levelVolume = clampVolume(volume);
  levelMuted = muted;
  const gain = playbackGain();
  if (gainNode) {
    try {
      gainNode.gain.value = gain;
    } catch {
      /* context is closed */
    }
  }
  const audio = sharedElement;
  if (audio && audio.dataset.prime === "") applyElementLevel(audio);
  if (gain === 0 && typeof window !== "undefined") {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* synthesis is optional */
    }
  }
}

function audioCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function element(): HTMLAudioElement | null {
  if (typeof document === "undefined") return null;
  if (!sharedElement) {
    const audio = document.createElement("audio");
    audio.setAttribute("playsinline", "true");
    audio.setAttribute("webkit-playsinline", "true");
    audio.preload = "auto";
    audio.style.display = "none";
    document.body.appendChild(audio);
    sharedElement = audio;
  }
  return sharedElement;
}

/** Call this synchronously inside a tap, before any await. */
export function unlockAudioSync(): void {
  const AudioCtx = audioCtor();
  if (AudioCtx) {
    sharedContext = sharedContext ?? new AudioCtx();
    if (sharedContext.state !== "running") void sharedContext.resume();
    try {
      const buffer = sharedContext.createBuffer(1, 1, 22050);
      const source = sharedContext.createBufferSource();
      source.buffer = buffer;
      // Direct to the destination. Routing this through the volume GainNode
      // would be silent when the listener is muted, and iOS would not unlock.
      source.connect(sharedContext.destination);
      source.start(0);
    } catch {
      /* the context is already running */
    }
  }
  const audio = element();
  if (audio) {
    const prime = String(++primeId);
    audio.dataset.prime = prime;
    audio.src = SILENT_WAV;
    const pending = audio.play();
    if (pending) {
      void pending.then(() => {
        if (audio.dataset.prime === prime) audio.pause();
      }).catch(() => undefined);
    }
  }
  try {
    window.speechSynthesis?.resume();
  } catch {
    /* synthesis is optional */
  }
}

function stopOutput() {
  try {
    activeSource?.stop();
  } catch {
    /* already stopped */
  }
  activeSource = null;
  sharedElement?.pause();
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
}

async function playDecoded(bytes: ArrayBuffer, rate: number, generation: number): Promise<void> {
  const context = sharedContext;
  if (!context) throw new Error("no audio context");
  if (context.state !== "running") await context.resume();
  if (context.state !== "running") throw new Error("audio context suspended");
  const decoded = await context.decodeAudioData(bytes.slice(0));
  if (generation !== playGeneration) return;
  await new Promise<void>((resolve, reject) => {
    const source = context.createBufferSource();
    source.buffer = decoded;
    source.playbackRate.value = rate;
    source.connect(outputNode(context));
    activeSource = source;
    const budget = window.setTimeout(() => {
      try {
        source.stop();
      } catch {
        /* already ended */
      }
      resolve();
    }, 30000);
    source.onended = () => {
      window.clearTimeout(budget);
      if (activeSource === source) activeSource = null;
      resolve();
    };
    try {
      source.start(0);
    } catch (error) {
      window.clearTimeout(budget);
      reject(error instanceof Error ? error : new Error("audio"));
    }
  });
}

function playElement(url: string, rate: number, generation: number): Promise<void> {
  const audio = element();
  if (!audio) return Promise.reject(new Error("no audio element"));
  audio.pause();
  audio.dataset.prime = "";
  audio.src = url;
  audio.playbackRate = rate;
  applyElementLevel(audio);
  audio.load();
  return new Promise((resolve, reject) => {
    const budget = window.setTimeout(() => {
      audio.pause();
      resolve();
    }, 30000);
    const finish = () => {
      window.clearTimeout(budget);
      resolve();
    };
    const fail = () => {
      window.clearTimeout(budget);
      reject(new Error("audio element"));
    };
    audio.onended = finish;
    audio.onerror = fail;
    if (generation !== playGeneration) {
      window.clearTimeout(budget);
      resolve();
      return;
    }
    const pending = audio.play();
    if (pending) void pending.catch(fail);
  });
}

async function playClip(url: string, rate: number, generation: number): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("audio fetch");
  const bytes = await response.arrayBuffer();
  if (generation !== playGeneration) return;
  try {
    await playDecoded(bytes, rate, generation);
    return;
  } catch {
    /* decode can fail on older iOS builds; the unlocked element is next */
  }
  const blobUrl = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
  try {
    await playElement(blobUrl, rate, generation);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export function speakText(text: string, lang: LangCode, rate: number): Promise<void> {
  const gain = playbackGain();
  // utterance.volume is ignored on iOS, so a muted line must not be spoken.
  if (gain === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const synth = window.speechSynthesis;
    if (!synth) {
      reject(new Error("no speech synthesis"));
      return;
    }
    synth.resume();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = speechTag(lang);
    utterance.rate = rate;
    utterance.volume = gain;
    const voices = synth.getVoices();
    const prefix = speechTag(lang).slice(0, 2).toLowerCase();
    const voice =
      voices.find((item) => item.lang.toLowerCase() === speechTag(lang).toLowerCase()) ||
      voices.find((item) => item.lang.toLowerCase().startsWith(prefix)) ||
      null;
    if (voice) utterance.voice = voice;
    const budget = window.setTimeout(() => resolve(), Math.min(28000, 1600 + text.length * 75));
    utterance.onend = () => {
      window.clearTimeout(budget);
      resolve();
    };
    utterance.onerror = (event) => {
      window.clearTimeout(budget);
      if (event.error === "canceled" || event.error === "interrupted") {
        resolve();
        return;
      }
      reject(new Error("speech synthesis failed"));
    };
    synth.speak(utterance);
  });
}

export function createSpeaker(handlers: {
  getRate: () => number;
  onSpeaking: (id: string | null) => void;
  onBlocked?: () => void;
  onPlayed?: () => void;
}) {
  let busy = false;
  let unlocked = false;
  const queue: SpokenLine[] = [];

  async function play(line: SpokenLine): Promise<boolean> {
    const generation = ++playGeneration;
    stopOutput();
    handlers.onSpeaking(line.id);
    const rate = handlers.getRate();
    try {
      if (line.audioUrl) {
        try {
          await playClip(line.audioUrl, rate, generation);
        } catch {
          if (generation !== playGeneration) return true;
          try {
            await playElement(line.audioUrl, rate, generation);
          } catch {
            if (generation !== playGeneration) return true;
            await speakText(line.text, line.lang, rate);
          }
        }
      } else {
        await speakText(line.text, line.lang, rate);
      }
      if (generation !== playGeneration) return true;
      handlers.onPlayed?.();
      return true;
    } catch {
      if (generation !== playGeneration) return true;
      handlers.onBlocked?.();
      return false;
    } finally {
      if (generation === playGeneration) handlers.onSpeaking(null);
    }
  }

  async function pump() {
    if (!unlocked || busy) return;
    const line = queue.shift();
    if (!line) {
      handlers.onSpeaking(null);
      return;
    }
    busy = true;
    await play(line);
    busy = false;
    void pump();
  }

  return {
    unlock() {
      unlockAudioSync();
      unlocked = true;
      void pump();
    },
    enqueue(line: SpokenLine) {
      queue.push(line);
      void pump();
    },
    replay(line: SpokenLine) {
      unlockAudioSync();
      unlocked = true;
      queue.unshift(line);
      void pump();
    },
    play,
    cancel() {
      playGeneration += 1;
      queue.length = 0;
      stopOutput();
      busy = false;
      handlers.onSpeaking(null);
    },
  };
}

export function clampRate(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1.25, Math.max(0.9, Math.round(value * 20) / 20));
}
