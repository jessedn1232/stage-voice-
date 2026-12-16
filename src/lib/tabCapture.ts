import type { LangCode } from "@shared/languages";
import {
  TAB_AUDIO_ENDED,
  TAB_AUDIO_MISSING,
  TAB_HEARING,
  TAB_MODEL_WAITING,
  TAB_TRANSCRIBING,
  countLiveAudioTracks,
  createTabPhraseBuffer,
  downmixChannels,
  levelFromRms,
  missingTabAudio,
  shareTracksEnded,
  resampleLinear,
  rmsFloat,
  shouldTranscribe,
  tabAudioBlockedMessage,
  tabAudioSupport,
  tabDisplayMediaConstraints,
  tabShareErrorMessage,
  whisperLanguage,
  WHISPER_SAMPLE_RATE,
} from "@shared/tabAudio";
import { preloadTabModel, transcribeTabAudio } from "./tabWhisper";

export interface TabCaptureHandlers {
  getSourceLang: () => LangCode;
  onPhraseText: (text: string) => void;
  onInterim: (text: string) => void;
  onError: (message: string) => void;
  onLevel: (level: number) => void;
  onHearing: (hearing: boolean) => void;
  onStopped: () => void;
  onModel: (message: string) => void;
}

/**
 * Share a browser tab (or a Windows screen with system audio) and transcribe
 * it on-device. getDisplayMedia has to be called inside the click, before any
 * await, or Chrome will reject it.
 */
export function startTabAudioCapture(handlers: TabCaptureHandlers): { stop: () => void } | null {
  const support = tabAudioSupport(navigator.userAgent);
  if (support !== "ok") {
    handlers.onError(tabAudioBlockedMessage(support));
    return null;
  }
  if (!navigator.mediaDevices?.getDisplayMedia) {
    handlers.onError(tabAudioBlockedMessage("other"));
    return null;
  }

  let closed = false;
  let stream: MediaStream | null = null;
  let context: AudioContext | null = null;
  let video: HTMLVideoElement | null = null;
  let modelReady = false;
  let transcribing = 0;
  const cleaners: (() => void)[] = [];

  const stopLevels = () => {
    handlers.onLevel(0);
    handlers.onHearing(false);
    handlers.onInterim("");
  };

  const teardown = () => {
    if (closed) return;
    closed = true;
    for (const clean of cleaners) clean();
    cleaners.length = 0;
    const current = stream;
    stream = null;
    current?.getTracks().forEach((track) => track.stop());
    if (video) {
      video.pause();
      video.srcObject = null;
      video.remove();
      video = null;
    }
    const audio = context;
    context = null;
    void audio?.close();
  };

  const fail = (message: string) => {
    if (closed) return;
    handlers.onError(message);
    stopLevels();
    handlers.onStopped();
    teardown();
  };

  void preloadTabModel(handlers.onModel)
    .then(() => {
      if (closed) return;
      modelReady = true;
    })
    .catch((error: unknown) => {
      if (closed) return;
      handlers.onError(error instanceof Error ? error.message : "The free speech model could not load. The microphone still works.");
    });

  let pending: Promise<MediaStream>;
  try {
    pending = navigator.mediaDevices.getDisplayMedia(tabDisplayMediaConstraints());
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    handlers.onError(tabShareErrorMessage(name));
    return null;
  }

  void pending
    .then((opened) => {
      if (closed) {
        opened.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = opened;
      if (missingTabAudio(countLiveAudioTracks(opened.getTracks()))) {
        fail(TAB_AUDIO_MISSING);
        return;
      }
      const shareEnded = () => {
        if (!closed) fail(TAB_AUDIO_ENDED);
      };
      for (const track of opened.getTracks()) {
        track.addEventListener("ended", shareEnded);
      }
      // Chrome's Stop sharing sets readyState to "ended". Some capture tracks
      // do that without delivering the ended event, which left the booth on
      // "Zoom audio live" after the share was already gone.
      const watch = window.setInterval(() => {
        const tracks = stream?.getTracks() ?? [];
        if (shareTracksEnded(tracks)) shareEnded();
      }, 300);
      cleaners.push(() => window.clearInterval(watch));

      video = document.createElement("video");
      video.muted = true;
      video.volume = 0;
      video.playsInline = true;
      video.autoplay = true;
      video.setAttribute("aria-hidden", "true");
      video.tabIndex = -1;
      video.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none";
      video.srcObject = opened;
      document.body.appendChild(video);
      void video.play().catch(() => undefined);

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        fail("This browser cannot read the shared tab audio. Use Chrome or Edge.");
        return;
      }
      context = new AudioCtx();
      void context.resume().catch(() => undefined);
      const source = context.createMediaStreamSource(opened);
      let processor: ScriptProcessorNode;
      try {
        processor = context.createScriptProcessor(4096, 1, 1);
      } catch {
        fail("This browser cannot read the shared tab audio. Use Chrome or Edge.");
        return;
      }
      const silent = context.createGain();
      silent.gain.value = 0;
      source.connect(processor);
      processor.connect(silent);
      silent.connect(context.destination);
      const buffer = createTabPhraseBuffer(context.sampleRate);
      const sampleRate = context.sampleRate;

      const transcribe = (samples: Float32Array) => {
        const audio = resampleLinear(samples, sampleRate, WHISPER_SAMPLE_RATE);
        if (!shouldTranscribe(audio.length)) return;
        transcribing += 1;
        handlers.onInterim(TAB_TRANSCRIBING);
        void transcribeTabAudio(audio, whisperLanguage(handlers.getSourceLang()))
          .then((text) => {
            if (closed) return;
            if (text) handlers.onPhraseText(text);
          })
          .catch((error: unknown) => {
            if (closed) return;
            handlers.onError(error instanceof Error ? error.message : "Could not transcribe the shared tab.");
          })
          .finally(() => {
            transcribing = Math.max(0, transcribing - 1);
            if (!closed && transcribing === 0) handlers.onInterim("");
          });
      };

      processor.onaudioprocess = (event) => {
        if (closed) return;
        const frame = downmixChannels(readChannels(event.inputBuffer));
        const rms = rmsFloat(frame);
        const step = buffer.push(frame, rms, performance.now());
        handlers.onLevel(levelFromRms(rms));
        handlers.onHearing(step.hearing);
        if (step.cut) {
          if (!modelReady) {
            handlers.onInterim(TAB_MODEL_WAITING);
            return;
          }
          transcribe(step.cut.samples);
          return;
        }
        if (step.hearing && transcribing === 0) handlers.onInterim(TAB_HEARING);
        else if (!step.hearing && transcribing === 0 && modelReady) handlers.onInterim("");
      };

      cleaners.push(() => {
        processor.onaudioprocess = null;
        processor.disconnect();
        source.disconnect();
        silent.disconnect();
        buffer.reset();
      });
    })
    .catch((error: unknown) => {
      const name = error instanceof DOMException ? error.name : "";
      fail(tabShareErrorMessage(name));
    });

  return {
    stop() {
      teardown();
      stopLevels();
    },
  };
}

function readChannels(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let index = 0; index < buffer.numberOfChannels; index += 1) {
    channels.push(buffer.getChannelData(index));
  }
  return channels;
}
