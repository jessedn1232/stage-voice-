import { consumeRecognition, createSegmenterState, type SegmenterState } from "./segmenter";

export type CaptureMode = "neural" | "browser";

/**
 * Browser speech recognition and getUserMedia cannot share the audio session
 * on iOS Safari. Open the device only for server-side transcription.
 */
export function opensDeviceCapture(mode: CaptureMode): boolean {
  return mode === "neural";
}

export function speechErrorMessage(code: string): { message: string; fatal: boolean } | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
      return {
        message: "Microphone permission is blocked. Allow the mic for this site, then tap it again.",
        fatal: true,
      };
    case "service-not-allowed":
      return {
        message: "Speech recognition isn’t allowed. On iPhone, check that Dictation is enabled, then tap the mic again.",
        fatal: true,
      };
    case "audio-capture":
      return {
        message:
          "No microphone was captured. Close other apps using the mic, including Zoom, then tap it again. If the meeting itself is what you need to translate, choose Zoom / tab audio.",
        fatal: true,
      };
    case "no-speech":
      return {
        message: "No speech was heard. Move closer and speak again. The microphone stays on.",
        fatal: false,
      };
    case "network":
      return {
        message: "Speech recognition lost the network. Check the connection and keep speaking.",
        fatal: false,
      };
    default:
      return code ? { message: `Speech recognition stopped (${code}).`, fatal: false } : null;
  }
}

export interface SpeechResultEvent {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface SpeechSessionHandlers {
  langTag: string;
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => unknown;
  later?: (fn: () => void, ms: number) => unknown;
  clear?: (id: unknown) => void;
  onInterim: (text: string) => void;
  onPhrase: (text: string) => void;
  onError: (message: string) => void;
  onHearing: (hearing: boolean) => void;
  /** Fatal errors stop the session. The caller must turn the mic control off. */
  onFatal?: () => void;
}

function readResults(event: SpeechResultEvent): { finals: string; interim: string } {
  let finals = "";
  let interim = "";
  for (let index = 0; index < event.results.length; index += 1) {
    const piece = event.results[index]?.[0]?.transcript ?? "";
    if (event.results[index]?.isFinal) finals += `${piece} `;
    else interim += piece;
  }
  return { finals, interim };
}

/**
 * Bind a speech recognizer. Call `start()` synchronously inside the tap
 * handler. iOS Safari drops recognition that begins after an await, and it
 * ends the session after every pause even when continuous is set.
 */
export function openSpeechSession(
  rec: SpeechRecognitionLike,
  handlers: SpeechSessionHandlers,
): { start: () => boolean; stop: () => void; hold: () => void; release: () => boolean } {
  const now = handlers.now ?? (() => Date.now());
  const schedule = handlers.schedule ?? ((fn, ms) => setInterval(fn, ms));
  const later = handlers.later ?? ((fn, ms) => setTimeout(fn, ms));
  const clear = handlers.clear ?? ((id) => {
    clearInterval(id as ReturnType<typeof setInterval>);
    clearTimeout(id as ReturnType<typeof setTimeout>);
  });

  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = handlers.langTag;

  let segmenter: SegmenterState = createSegmenterState();
  let last = { finals: "", interim: "" };
  let seenInterim = "";
  let changedAt = now();
  let stopped = false;
  let held = false;
  let restarting = false;
  const timers: unknown[] = [];

  const apply = (ended: boolean) => {
    if (last.interim !== seenInterim) {
      seenInterim = last.interim;
      changedAt = now();
    }
    const flush = ended ? "end" : now() - changedAt >= 800 ? "pause" : "off";
    const result = consumeRecognition(segmenter, {
      finals: last.finals,
      interim: last.interim,
      flush,
    });
    segmenter = result.state;
    const display = result.interim || last.interim.replace(/\s+/g, " ").trim();
    handlers.onInterim(ended ? "" : display);
    handlers.onHearing(!ended && Boolean(display));
    for (const phrase of result.phrases) handlers.onPhrase(phrase);
    if (ended) {
      segmenter = createSegmenterState();
      last = { finals: "", interim: "" };
      seenInterim = "";
    }
  };

  rec.onresult = (event) => {
    if (stopped || held) return;
    last = readResults(event);
    const raw = last.interim.replace(/\s+/g, " ").trim();
    if (raw) {
      handlers.onInterim(raw);
      handlers.onHearing(true);
    }
    apply(Boolean(event.results[event.results.length - 1]?.isFinal));
  };

  rec.onerror = (event) => {
    const info = speechErrorMessage(event.error ?? "");
    if (!info) return;
    if (info.fatal) stopped = true;
    handlers.onError(info.message);
    if (info.fatal) handlers.onFatal?.();
  };

  const restart = () => {
    if (stopped || held) return;
    restarting = true;
    try {
      rec.start();
    } catch {
      const retry = later(() => {
        if (stopped || held) return;
        try {
          rec.start();
        } catch {
          /* iOS can still be closing the previous session */
        }
      }, 200);
      timers.push(retry);
    } finally {
      restarting = false;
    }
  };

  rec.onend = () => {
    // A fatal error has already reported itself. Do not flush a phrase or
    // clear the message by treating that end as a normal pause.
    if (stopped || held) return;
    apply(true);
    restart();
  };

  const tick = schedule(() => {
    if (!stopped && !held) apply(false);
  }, 250);
  timers.push(tick);

  return {
    start() {
      try {
        rec.start();
        // A fatal error can fire inside start() itself. Do not report success
        // or the mic control stays on after recognition has already stopped.
        return !stopped;
      } catch {
        if (!restarting) handlers.onError("Could not start speech recognition. Tap the microphone again.");
        return false;
      }
    },
    hold() {
      held = true;
      last = { finals: "", interim: "" };
      seenInterim = "";
      try {
        rec.stop();
      } catch {
        try {
          rec.abort();
        } catch {
          /* already stopped */
        }
      }
    },
    release() {
      if (stopped) return false;
      held = false;
      try {
        rec.start();
        return true;
      } catch {
        restart();
        return true;
      }
    },
    stop() {
      stopped = true;
      for (const timer of timers) clear(timer);
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      try {
        rec.abort();
      } catch {
        try {
          rec.stop();
        } catch {
          /* already stopped */
        }
      }
    },
  };
}
