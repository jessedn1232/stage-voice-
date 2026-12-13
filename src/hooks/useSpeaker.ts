import { useCallback, useEffect, useRef, useState } from "react";
import { MUTE_KEY, VOLUME_KEY, clampVolume, parseStoredMuted, parseStoredVolume } from "../lib/playbackLevel";
import { AUDIO_BLOCKED, applyPlaybackLevel, clampRate, createSpeaker, unlockAudioSync, type SpokenLine } from "../lib/speaker";

function readRate(): number {
  try {
    return clampRate(Number(localStorage.getItem("stagevoice.rate") ?? "1"));
  } catch {
    return 1;
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem("stagevoice.voice") !== "0";
  } catch {
    return true;
  }
}

function readVolume(): number {
  try {
    return parseStoredVolume(localStorage.getItem(VOLUME_KEY));
  } catch {
    return 100;
  }
}

function readMuted(): boolean {
  try {
    return parseStoredMuted(localStorage.getItem(MUTE_KEY));
  } catch {
    return false;
  }
}

export function useSpeaker() {
  const [rate, setRateState] = useState(readRate);
  const [enabled, setEnabledState] = useState(readEnabled);
  const [volume, setVolumeState] = useState(readVolume);
  const [muted, setMutedState] = useState(readMuted);
  const [unlocked, setUnlocked] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState("");
  const rateRef = useRef(rate);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  rateRef.current = rate;
  volumeRef.current = volume;
  mutedRef.current = muted;

  useEffect(() => {
    applyPlaybackLevel(volume, muted);
  }, [volume, muted]);
  const speakerRef = useRef<ReturnType<typeof createSpeaker> | null>(null);
  if (!speakerRef.current) {
    speakerRef.current = createSpeaker({
      getRate: () => rateRef.current,
      onSpeaking: setSpeakingId,
      onBlocked: () => setPlaybackError(AUDIO_BLOCKED),
      onPlayed: () => setPlaybackError(""),
    });
  }
  const speaker = speakerRef.current;

  function setRate(value: number) {
    const next = clampRate(value);
    setRateState(next);
    try {
      localStorage.setItem("stagevoice.rate", String(next));
    } catch {
      /* ignore */
    }
  }

  function setVolume(value: number) {
    const next = clampVolume(value);
    volumeRef.current = next;
    setVolumeState(next);
    applyPlaybackLevel(next, mutedRef.current);
    try {
      localStorage.setItem(VOLUME_KEY, String(next));
    } catch {
      /* private mode */
    }
  }

  function setMuted(value: boolean) {
    mutedRef.current = value;
    setMutedState(value);
    applyPlaybackLevel(volumeRef.current, value);
    try {
      localStorage.setItem(MUTE_KEY, value ? "1" : "0");
    } catch {
      /* private mode */
    }
  }

  function setEnabled(value: boolean) {
    if (value) unlock();
    else speaker.cancel();
    setEnabledState(value);
    try {
      localStorage.setItem("stagevoice.voice", value ? "1" : "0");
    } catch {
      /* ignore */
    }
  }

  function unlock() {
    unlockAudioSync();
    speaker.unlock();
    setUnlocked(true);
  }

  const enqueue = useCallback(
    (line: SpokenLine) => {
      speaker.enqueue(line);
    },
    [speaker],
  );

  const replay = useCallback(
    (line: SpokenLine) => {
      unlockAudioSync();
      setUnlocked(true);
      speaker.replay(line);
    },
    [speaker],
  );

  const play = useCallback(
    (line: SpokenLine) => {
      setUnlocked(true);
      return speaker.play(line);
    },
    [speaker],
  );

  return {
    rate,
    setRate,
    volume,
    setVolume,
    muted,
    setMuted,
    enabled,
    setEnabled,
    unlocked,
    unlock,
    speakingId,
    playbackError,
    enqueue,
    replay,
    play,
    cancel: speaker.cancel,
  };
}
