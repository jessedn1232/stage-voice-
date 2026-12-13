import { beforeEach, describe, expect, it } from "vitest";
import { applyPlaybackLevel, readPlaybackLevel, speakText } from "../src/lib/speaker";

describe("speaker applies the level without a browser", () => {
  beforeEach(() => {
    applyPlaybackLevel(100, false);
  });

  it("stores mute separately from the slider percent", () => {
    applyPlaybackLevel(55, true);
    expect(readPlaybackLevel()).toEqual({ volume: 55, muted: true, gain: 0 });
    applyPlaybackLevel(55, false);
    expect(readPlaybackLevel()).toEqual({ volume: 55, muted: false, gain: 0.55 });
  });

  it("does not call speech synthesis while muted", async () => {
    applyPlaybackLevel(80, true);
    await expect(speakText("Welcome to Vital Health.", "en", 1)).resolves.toBeUndefined();
  });
});
