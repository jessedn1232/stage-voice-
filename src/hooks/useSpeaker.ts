import { useCallback, useRef, useState } from "react";
import { clampRate, createSpeaker, type SpokenLine } from "../lib/speaker";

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

export function useSpeaker() {
  const [rate, setRateState] = useState(readRate);
  const [enabled, setEnabledState] = useState(readEnabled);
  const [unlocked, setUnlocked] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const speakerRef = useRef<ReturnType<typeof createSpeaker> | null>(null);
  if (!speakerRef.current) {
    speakerRef.current = createSpeaker({
      getRate: () => rateRef.current,
      onSpeaking: setSpeakingId,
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

  function setEnabled(value: boolean) {
    setEnabledState(value);
    try {
      localStorage.setItem("stagevoice.voice", value ? "1" : "0");
    } catch {
      /* ignore */
    }
  }

  async function unlock() {
    await speaker.unlock();
    setUnlocked(true);
  }

  const enqueue = useCallback((line: SpokenLine) => {
    speaker.enqueue(line);
  }, [speaker]);

  const replay = useCallback((line: SpokenLine) => {
    void speaker.unlock().then(() => {
      setUnlocked(true);
      speaker.replay(line);
    });
  }, [speaker]);

  return { rate, setRate, enabled, setEnabled, unlocked, unlock, speakingId, enqueue, replay };
}
