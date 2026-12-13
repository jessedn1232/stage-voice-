export interface VadConfig {
  startRms: number;
  stopRms: number;
  minSpeechMs: number;
  silenceMs: number;
  maxSpeechMs: number;
}

export const DEFAULT_VAD: VadConfig = {
  startRms: 0.045,
  stopRms: 0.03,
  minSpeechMs: 320,
  silenceMs: 460,
  maxSpeechMs: 8000,
};

export interface VadState {
  speaking: boolean;
  speechStartedAt: number | null;
  silenceStartedAt: number | null;
}

export type VadEvent = "start" | "end" | "cancel" | "force-end";

export function createVadState(): VadState {
  return { speaking: false, speechStartedAt: null, silenceStartedAt: null };
}

export function vadStep(
  state: VadState,
  rms: number,
  now: number,
  config: VadConfig = DEFAULT_VAD,
): { state: VadState; event: VadEvent | null } {
  if (!state.speaking) {
    if (rms >= config.startRms) {
      return {
        state: { speaking: true, speechStartedAt: now, silenceStartedAt: null },
        event: "start",
      };
    }
    return { state, event: null };
  }

  const started = state.speechStartedAt ?? now;
  if (now - started >= config.maxSpeechMs) {
    return { state: createVadState(), event: "force-end" };
  }

  if (rms >= config.stopRms) {
    return {
      state: { speaking: true, speechStartedAt: started, silenceStartedAt: null },
      event: null,
    };
  }

  const silenceStarted = state.silenceStartedAt ?? now;
  if (now - silenceStarted < config.silenceMs) {
    return {
      state: { speaking: true, speechStartedAt: started, silenceStartedAt: silenceStarted },
      event: null,
    };
  }

  const spokeFor = silenceStarted - started;
  return {
    state: createVadState(),
    event: spokeFor >= config.minSpeechMs ? "end" : "cancel",
  };
}
