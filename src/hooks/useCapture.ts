import { useEffect, useRef, useState } from "react";
import { speechTag, type LangCode } from "@shared/languages";
import { consumeRecognition, createSegmenterState } from "@shared/segmenter";
import { createVadState, vadStep } from "@shared/vad";

export interface CaptureOptions {
  active: boolean;
  mode: "neural" | "browser";
  deviceId: string;
  sourceLang: LangCode;
  onPhraseText: (text: string) => void;
  onPhraseAudio: (blob: Blob) => void;
  onInterim: (text: string) => void;
  onError: (message: string) => void;
  onLevel: (level: number) => void;
  onHearing: (hearing: boolean) => void;
}

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

interface RecEvent {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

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
  const { active, mode, deviceId, sourceLang } = options;

  useEffect(() => {
    if (!active) {
      live.current.onLevel(0);
      live.current.onHearing(false);
      live.current.onInterim("");
      return;
    }

    const handlers = {
      get onPhraseText() {
        return live.current.onPhraseText;
      },
      get onPhraseAudio() {
        return live.current.onPhraseAudio;
      },
      get onInterim() {
        return live.current.onInterim;
      },
      get onError() {
        return live.current.onError;
      },
      get onLevel() {
        return live.current.onLevel;
      },
      get onHearing() {
        return live.current.onHearing;
      },
    };
    let cancel = false;
    let stream: MediaStream | null = null;
    let meterContext: AudioContext | null = null;
    const cleaners: (() => void)[] = [];

    const constraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (deviceId) constraints.deviceId = { exact: deviceId };

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      } catch {
        if (!cancel) handlers.onError("Microphone permission is blocked. Allow the mic in the browser, then try again.");
        return;
      }
      if (cancel || !stream) {
        stream?.getTracks().forEach((track) => track.stop());
        return;
      }

      const listed = await navigator.mediaDevices.enumerateDevices();
      if (!cancel) setDevices(listed.filter((device) => device.kind === "audioinput"));

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        meterContext = new AudioCtx();
        const source = meterContext.createMediaStreamSource(stream);
        const analyser = meterContext.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        let raf = 0;
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          handlers.onLevel(Math.min(1, rmsOf(data) * 3.4));
          raf = requestAnimationFrame(tick);
        };
        tick();
        cleaners.push(() => {
          cancelAnimationFrame(raf);
          source.disconnect();
        });
      }

      const canRecord = mode === "neural" && typeof MediaRecorder !== "undefined";
      if (canRecord) cleaners.push(startVadRecorder(stream, handlers, () => cancel));
      else cleaners.push(startBrowserSpeech(sourceLang, handlers, () => cancel));
    };

    void start();
    return () => {
      cancel = true;
      for (const clean of cleaners) clean();
      stream?.getTracks().forEach((track) => track.stop());
      void meterContext?.close();
      live.current.onLevel(0);
      live.current.onHearing(false);
    };
  }, [active, mode, deviceId, sourceLang]);

  return { devices };
}

function startVadRecorder(
  stream: MediaStream,
  handlers: Pick<CaptureOptions, "onPhraseAudio" | "onHearing" | "onError">,
  cancelled: () => boolean,
): () => void {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    handlers.onError("This browser cannot record the selected audio device.");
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
      if (!discard && blob.size > 200) handlers.onPhraseAudio(blob);
    };
    activeRecorder.start();
  };

  const tick = () => {
    if (cancelled()) return;
    analyser.getByteTimeDomainData(data);
    const step = vadStep(vad, rmsOf(data), performance.now());
    vad = step.state;
    if (step.event === "start") {
      handlers.onHearing(true);
      begin();
    } else if (step.event === "end" || step.event === "force-end") {
      handlers.onHearing(false);
      finish(false);
    } else if (step.event === "cancel") {
      handlers.onHearing(false);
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

function startBrowserSpeech(
  sourceLang: LangCode,
  handlers: Pick<CaptureOptions, "onPhraseText" | "onInterim" | "onError">,
  cancelled: () => boolean,
): () => void {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    handlers.onError("This browser has no speech recognizer. Type the line, or use Chrome, Edge, or Safari.");
    return () => undefined;
  }
  const rec = new Ctor();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = speechTag(sourceLang);
  let segmenter = createSegmenterState();
  let last = { finals: "", interim: "" };
  let seenInterim = "";
  let changedAt = Date.now();
  let stopped = false;

  const apply = (ended: boolean) => {
    if (last.interim !== seenInterim) {
      seenInterim = last.interim;
      changedAt = Date.now();
    }
    const flush = ended ? "end" : Date.now() - changedAt >= 800 ? "pause" : "off";
    const result = consumeRecognition(segmenter, {
      finals: last.finals,
      interim: last.interim,
      flush,
    });
    segmenter = result.state;
    for (const phrase of result.phrases) handlers.onPhraseText(phrase);
    handlers.onInterim(result.interim);
  };

  rec.onresult = (event) => {
    let finals = "";
    let interim = "";
    for (let index = 0; index < event.results.length; index += 1) {
      const piece = event.results[index]?.[0]?.transcript ?? "";
      if (event.results[index]?.isFinal) finals += `${piece} `;
      else interim += piece;
    }
    last = { finals, interim };
    const latest = event.results[event.results.length - 1];
    apply(Boolean(latest?.isFinal));
  };
  rec.onerror = (event) => {
    const code = event.error ?? "";
    if (code === "no-speech" || code === "aborted") return;
    if (code === "not-allowed" || code === "service-not-allowed") {
      stopped = true;
      handlers.onError("Microphone permission is blocked. Allow the mic in the browser, then enable it again.");
    }
  };
  rec.onend = () => {
    apply(true);
    segmenter = createSegmenterState();
    last = { finals: "", interim: "" };
    if (!stopped && !cancelled()) {
      try {
        rec.start();
      } catch {
        /* already started */
      }
    }
  };

  try {
    rec.start();
  } catch {
    handlers.onError("Could not start speech recognition.");
    return () => undefined;
  }

  const timer = window.setInterval(() => apply(false), 250);
  return () => {
    stopped = true;
    window.clearInterval(timer);
    rec.onend = null;
    try {
      rec.abort();
    } catch {
      /* already stopped */
    }
  };
}
