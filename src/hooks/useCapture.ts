import { useCallback, useEffect, useRef, useState } from "react";
import { speechTag, type LangCode } from "@shared/languages";
import { createVadState, vadStep } from "@shared/vad";
import { openSpeechSession, opensDeviceCapture, type SpeechRecognitionLike } from "@shared/speechSession";
import type { AudioSource } from "@shared/tabAudio";
import { startTabAudioCapture } from "../lib/tabCapture";

export interface CaptureOptions {
  active: boolean;
  mode: "neural" | "browser";
  source: AudioSource;
  deviceId: string;
  sourceLang: LangCode;
  onPhraseText: (text: string) => void;
  onPhraseAudio: (blob: Blob) => void;
  onInterim: (text: string) => void;
  onError: (message: string) => void;
  onLevel: (level: number) => void;
  onHearing: (hearing: boolean) => void;
  onStopped?: () => void;
  onModel?: (message: string) => void;
}

export interface CaptureStart {
  sourceLang?: LangCode;
  deviceId?: string;
  mode?: "neural" | "browser";
  source?: AudioSource;
}

type Rec = SpeechRecognitionLike;

function recognitionCtor(): (new () => Rec) | null {
  const host = window as unknown as {
    SpeechRecognition?: new () => Rec;
    webkitSpeechRecognition?: new () => Rec;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

function pickMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function rmsOf(data: Uint8Array): number {
  let sum = 0;
  for (const value of data) {
    const sample = (value - 128) / 128;
    sum += sample * sample;
  }
  return Math.sqrt(sum / data.length);
}

export function useCapture(options: CaptureOptions) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const live = useRef(options);
  live.current = options;
  const session = useRef<{ stop: () => void } | null>(null);

  const stop = useCallback(() => {
    const running = session.current;
    session.current = null;
    running?.stop();
    if (!running) return;
    live.current.onLevel(0);
    live.current.onHearing(false);
    live.current.onInterim("");
  }, []);

  const start = useCallback(
    (overrides: CaptureStart = {}) => {
      stop();
      const current = { ...live.current, ...overrides };
      if (current.source === "tab") {
        const tab = startTabAudioCapture({
          getSourceLang: () => live.current.sourceLang,
          onPhraseText: (text) => live.current.onPhraseText(text),
          onInterim: (text) => live.current.onInterim(text),
          onError: (message) => live.current.onError(message),
          onLevel: (level) => live.current.onLevel(level),
          onHearing: (hearing) => live.current.onHearing(hearing),
          onStopped: () => live.current.onStopped?.(),
          onModel: (message) => live.current.onModel?.(message),
        });
        if (!tab) return false;
        session.current = tab;
        return true;
      }
      if (opensDeviceCapture(current.mode)) {
        const neural = startNeuralCapture(current, live, setDevices);
        session.current = neural;
        return true;
      }
      const browser = startBrowserCapture(current.sourceLang, live);
      if (!browser) return false;
      session.current = browser;
      return true;
    },
    [stop],
  );

  useEffect(() => {
    if (!options.active) stop();
  }, [options.active, stop]);

  useEffect(() => () => stop(), [stop]);

  return { devices, start, stop };
}

function startBrowserCapture(
  sourceLang: LangCode,
  live: { current: CaptureOptions },
): { stop: () => void } | null {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    live.current.onError("This browser has no speech recognizer. Type the line, or use Chrome, Edge, or Safari.");
    return null;
  }
  const rec = new Ctor();
  const bound = openSpeechSession(rec, {
    langTag: speechTag(sourceLang),
    onInterim: (text) => {
      live.current.onInterim(text);
      if (text) live.current.onError("");
    },
    onPhrase: (text) => live.current.onPhraseText(text),
    onError: (message) => live.current.onError(message),
    onFatal: () => live.current.onStopped?.(),
    onHearing: (hearing) => {
      live.current.onHearing(hearing);
      // The browser recognizer does not expose samples. Light the meter while
      // it is hearing so a live mic does not look switched off.
      live.current.onLevel(hearing ? 0.62 : 0);
    },
  });
  if (!bound.start()) {
    bound.stop();
    return null;
  }
  return bound;
}

function startNeuralCapture(
  options: CaptureOptions,
  live: { current: CaptureOptions },
  setDevices: (devices: MediaDeviceInfo[]) => void,
): { stop: () => void } {
  let cancel = false;
  let stream: MediaStream | null = null;
  let meterContext: AudioContext | null = null;
  const cleaners: (() => void)[] = [];

  const constraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };
  if (options.deviceId) constraints.deviceId = { exact: options.deviceId };

  if (!navigator.mediaDevices?.getUserMedia) {
    options.onError("This browser cannot open the selected microphone.");
    options.onStopped?.();
    return { stop() {} };
  }

  // Invoked inside the tap so iOS Safari still treats it as a user gesture.
  const pending = navigator.mediaDevices.getUserMedia({ audio: constraints });
  void pending
    .then(async (opened) => {
      stream = opened;
      if (cancel) {
        opened.getTracks().forEach((track) => track.stop());
        return;
      }
      const listed = await navigator.mediaDevices.enumerateDevices();
      if (!cancel) setDevices(listed.filter((device) => device.kind === "audioinput"));

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        meterContext = new AudioCtx();
        const source = meterContext.createMediaStreamSource(opened);
        const analyser = meterContext.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        let raf = 0;
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          live.current.onLevel(Math.min(1, rmsOf(data) * 3.4));
          raf = requestAnimationFrame(tick);
        };
        tick();
        cleaners.push(() => {
          cancelAnimationFrame(raf);
          source.disconnect();
        });
      }
      cleaners.push(startVadRecorder(opened, live, () => cancel));
    })
    .catch(() => {
      if (cancel) return;
      live.current.onError("Microphone permission is blocked. Allow the mic in the browser, then try again.");
      live.current.onStopped?.();
    });

  return {
    stop() {
      cancel = true;
      for (const clean of cleaners) clean();
      stream?.getTracks().forEach((track) => track.stop());
      void meterContext?.close();
    },
  };
}

function startVadRecorder(
  stream: MediaStream,
  live: { current: CaptureOptions },
  cancelled: () => boolean,
): () => void {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    live.current.onError("This browser cannot record the selected audio device.");
    return () => undefined;
  }
  const context = new AudioCtx();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  let vad = createVadState();
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let discard = false;
  let raf = 0;
  const mime = pickMime();

  const finish = (shouldDiscard: boolean) => {
    discard = shouldDiscard;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const begin = () => {
    if (recorder && recorder.state === "recording") return;
    chunks = [];
    discard = false;
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const activeRecorder = recorder;
    activeRecorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    activeRecorder.onstop = () => {
      const blob = new Blob(chunks, { type: activeRecorder.mimeType || mime || "audio/webm" });
      chunks = [];
      recorder = null;
      if (!discard && blob.size > 200) live.current.onPhraseAudio(blob);
    };
    activeRecorder.start();
  };

  const tick = () => {
    if (cancelled()) return;
    analyser.getByteTimeDomainData(data);
    const step = vadStep(vad, rmsOf(data), performance.now());
    vad = step.state;
    if (step.event === "start") {
      live.current.onHearing(true);
      begin();
    } else if (step.event === "end" || step.event === "force-end") {
      live.current.onHearing(false);
      finish(false);
    } else if (step.event === "cancel") {
      live.current.onHearing(false);
      finish(true);
    }
    raf = requestAnimationFrame(tick);
  };
  tick();

  return () => {
    cancelAnimationFrame(raf);
    finish(true);
    source.disconnect();
    void context.close();
  };
}
