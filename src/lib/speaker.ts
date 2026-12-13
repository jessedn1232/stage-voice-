import { speechTag, type LangCode } from "@shared/languages";

export interface SpokenLine {
  id: string;
  text: string;
  lang: LangCode;
  audioUrl: string | null;
}

const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

export function createSpeaker(handlers: { getRate: () => number; onSpeaking: (id: string | null) => void }) {
  let unlocked = false;
  let busy = false;
  const queue: SpokenLine[] = [];
  let audioContext: AudioContext | null = null;
  let currentAudio: HTMLAudioElement | null = null;

  async function unlock() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioContext = audioContext ?? new AudioCtx();
      if (audioContext.state !== "running") await audioContext.resume();
      const buffer = audioContext.createBuffer(1, 1, 22050);
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      source.start();
    }
    const primer = new Audio(SILENT_WAV);
    primer.volume = 0.01;
    try {
      await primer.play();
    } catch {
      /* the gesture still counts on most browsers once play() is called */
    }
    window.speechSynthesis?.resume();
    unlocked = true;
    void pump();
  }

  function enqueue(line: SpokenLine) {
    queue.push(line);
    void pump();
  }

  function replay(line: SpokenLine) {
    queue.unshift(line);
    void pump();
  }

  function cancel() {
    queue.length = 0;
    currentAudio?.pause();
    window.speechSynthesis?.cancel();
    busy = false;
    handlers.onSpeaking(null);
  }

  async function pump() {
    if (!unlocked || busy) return;
    const line = queue.shift();
    if (!line) {
      handlers.onSpeaking(null);
      return;
    }
    busy = true;
    handlers.onSpeaking(line.id);
    try {
      if (line.audioUrl) await playUrl(line.audioUrl, handlers.getRate());
      else await speakText(line.text, line.lang, handlers.getRate());
    } catch {
      try {
        await speakText(line.text, line.lang, handlers.getRate());
      } catch {
        /* skip a line that neither path can speak */
      }
    }
    busy = false;
    handlers.onSpeaking(null);
    void pump();
  }

  function playUrl(url: string, rate: number) {
    return new Promise<void>((resolve, reject) => {
      const audio = new Audio(url);
      currentAudio = audio;
      audio.playbackRate = rate;
      const budget = window.setTimeout(() => {
        audio.pause();
        resolve();
      }, 30000);
      audio.onended = () => {
        window.clearTimeout(budget);
        if (currentAudio === audio) currentAudio = null;
        resolve();
      };
      audio.onerror = () => {
        window.clearTimeout(budget);
        reject(new Error("audio"));
      };
      void audio.play().catch((error: unknown) => {
        window.clearTimeout(budget);
        reject(error instanceof Error ? error : new Error("audio"));
      });
    });
  }

  return {
    unlock,
    enqueue,
    replay,
    cancel,
    get unlocked() {
      return unlocked;
    },
  };
}

export function speakText(text: string, lang: LangCode, rate: number): Promise<void> {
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
    utterance.onerror = () => {
      window.clearTimeout(budget);
      reject(new Error("speech synthesis failed"));
    };
    synth.speak(utterance);
  });
}

export function clampRate(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1.25, Math.max(0.9, Math.round(value * 20) / 20));
}
