import { describe, expect, it } from "vitest";
import {
  clampVolume,
  gainFromControls,
  isIosUserAgent,
  parseStoredMuted,
  parseStoredVolume,
  volumeSliderAvailable,
} from "../src/lib/playbackLevel";

describe("playback level", () => {
  it("clamps the slider to a whole percent", () => {
    expect(clampVolume(33.4)).toBe(33);
    expect(clampVolume(33.5)).toBe(34);
    expect(clampVolume(140)).toBe(100);
    expect(clampVolume(-8)).toBe(0);
    expect(clampVolume(Number.NaN)).toBe(100);
    expect(parseStoredVolume(null)).toBe(100);
    expect(parseStoredVolume("")).toBe(100);
    expect(parseStoredVolume("40")).toBe(40);
    expect(parseStoredVolume("nope")).toBe(100);
    expect(parseStoredMuted(null)).toBe(false);
    expect(parseStoredMuted("0")).toBe(false);
    expect(parseStoredMuted("1")).toBe(true);
  });

  it("mutes by zeroing gain and otherwise uses the slider", () => {
    expect(gainFromControls(100, false)).toBe(1);
    expect(gainFromControls(40, false)).toBe(0.4);
    expect(gainFromControls(0, false)).toBe(0);
    expect(gainFromControls(40, true)).toBe(0);
  });

  it("keeps the slider when Web Audio can host a GainNode, including iPhone", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15";
    const desktop = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0";
    expect(isIosUserAgent(iphone)).toBe(true);
    expect(isIosUserAgent(desktop, 0)).toBe(false);
    expect(isIosUserAgent(desktop, 5)).toBe(true);
    expect(volumeSliderAvailable({ userAgent: iphone, hasAudioContext: true })).toBe(true);
    expect(volumeSliderAvailable({ userAgent: iphone, hasAudioContext: false })).toBe(false);
    expect(volumeSliderAvailable({ userAgent: desktop, hasAudioContext: false })).toBe(true);
  });
});
