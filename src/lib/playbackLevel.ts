export const VOLUME_KEY = "stagevoice.volume";
export const MUTE_KEY = "stagevoice.muted";

/** Integer percent from 0 to 100. Invalid values fall back to full volume. */
export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function parseStoredVolume(raw: string | null | undefined): number {
  if (raw == null || raw.trim() === "") return 100;
  return clampVolume(Number(raw));
}

export function parseStoredMuted(raw: string | null | undefined): boolean {
  return raw === "1";
}

/** Linear gain for a GainNode or an element. Mute wins over the slider. */
export function gainFromControls(volume: number, muted: boolean): number {
  if (muted) return 0;
  return clampVolume(volume) / 100;
}

/**
 * iPhone, iPod, iPad, and iPadOS 13+ which reports a Macintosh user agent
 * with a touch screen.
 */
export function isIosUserAgent(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPad|iPhone|iPod/i.test(userAgent)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/**
 * HTMLMediaElement.volume is ignored on iOS Safari. Decoded playback goes
 * through a Web Audio GainNode, so the slider stays when AudioContext exists.
 * Without that context, iOS can only mute (element.muted).
 */
export function volumeSliderAvailable(input: {
  userAgent: string;
  maxTouchPoints?: number;
  hasAudioContext: boolean;
}): boolean {
  if (input.hasAudioContext) return true;
  return !isIosUserAgent(input.userAgent, input.maxTouchPoints ?? 0);
}
