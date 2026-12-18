import { describe, expect, it } from "vitest";
import { LANGS } from "../shared/languages";
import {
  TAB_AUDIO_ENDED,
  TAB_AUDIO_LIMIT,
  TAB_AUDIO_MISSING,
  TAB_BACKLOG,
  TAB_VAD,
  WHISPER_MODEL_ID,
  WHISPER_SAMPLE_RATE,
  captureRoute,
  countLiveAudioTracks,
  createTabPhraseBuffer,
  downmixChannels,
  levelFromRms,
  mergeFloat32,
  missingTabAudio,
  shareTracksEnded,
  normalizeWhisperText,
  resampleLinear,
  rmsFloat,
  shouldTranscribe,
  HOST_MIC_SUMMARY,
  HOST_TAB_SUMMARY,
  hostCaptureCopy,
  tabAudioBlockedMessage,
  tabAudioSupport,
  tabAudioSupported,
  tabDisplayMediaConstraints,
  tabShareErrorMessage,
  whisperLanguage,
  whisperLoadError,
  whisperProgressLabel,
  zoomChatMessage,
} from "../shared/tabAudio";
import { zoomGuideText } from "../shared/zoomGuide";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

describe("zoom tab audio", () => {
  it("allows Chrome and Edge on a computer and blocks Safari, Firefox, and phones", () => {
    expect(tabAudioSupport(CHROME)).toBe("ok");
    expect(tabAudioSupport(EDGE)).toBe("ok");
    expect(tabAudioSupported(CHROME)).toBe(true);
    expect(tabAudioSupport(FIREFOX)).toBe("firefox");
    expect(tabAudioSupport(SAFARI)).toBe("safari");
    expect(tabAudioSupport(IPHONE)).toBe("mobile");
    expect(tabAudioSupport(ANDROID)).toBe("mobile");
    expect(tabAudioSupport("")).toBe("other");
    expect(tabAudioBlockedMessage("firefox")).toMatch(/Firefox/);
    expect(tabAudioBlockedMessage("safari")).toMatch(/Safari/);
    expect(tabAudioBlockedMessage("mobile")).toMatch(/computer/);
  });

  it("asks Chrome for tab audio with video so the share-audio checkbox appears", () => {
    expect(tabDisplayMediaConstraints()).toEqual({ audio: true, video: true });
  });

  it("treats a missing or ended audio track as a forgotten share-audio checkbox", () => {
    expect(countLiveAudioTracks([{ kind: "video", readyState: "live" }])).toBe(0);
    expect(countLiveAudioTracks([{ kind: "audio", readyState: "ended" }])).toBe(0);
    expect(countLiveAudioTracks([{ kind: "audio", readyState: "live", enabled: false }])).toBe(0);
    expect(countLiveAudioTracks([{ kind: "audio", readyState: "live" }])).toBe(1);
    expect(missingTabAudio(0)).toBe(true);
    expect(missingTabAudio(1)).toBe(false);
    expect(shareTracksEnded([])).toBe(false);
    expect(shareTracksEnded([{ readyState: "live" }])).toBe(false);
    expect(shareTracksEnded([{ readyState: "ended" }, { readyState: "ended" }])).toBe(true);
    expect(TAB_AUDIO_MISSING).toMatch(/Share tab audio/);
    expect(TAB_AUDIO_ENDED).toMatch(/stopped/i);
    expect(tabShareErrorMessage("NotAllowedError")).toMatch(/cancelled/i);
    expect(TAB_AUDIO_LIMIT).toMatch(/Whisper Tiny/);
    expect(TAB_AUDIO_LIMIT).toMatch(/Safari/);
    expect(TAB_AUDIO_LIMIT).toMatch(/Firefox/);
    expect(HOST_TAB_SUMMARY).not.toMatch(/Whisper|40 MB|Safari|Firefox/);
    expect(HOST_MIC_SUMMARY.length).toBeLessThan(90);
    const tab = hostCaptureCopy("tab", "browser");
    expect(tab.summary).toBe(HOST_TAB_SUMMARY);
    expect(tab.help).toBe(TAB_AUDIO_LIMIT);
    const mic = hostCaptureCopy("mic", "browser");
    expect(mic.summary).toBe(HOST_MIC_SUMMARY);
    expect(mic.help).not.toMatch(/Whisper Tiny/);
    expect(hostCaptureCopy("mic", "neural").summary).not.toBe(mic.summary);
  });

  it("keeps the microphone path and never sends tab audio to a paid transcriber", () => {
    expect(captureRoute("mic", "browser")).toBe("browser");
    expect(captureRoute("mic", "neural")).toBe("neural");
    expect(captureRoute("tab", "browser")).toBe("tab");
    expect(captureRoute("tab", "neural")).toBe("tab");
    expect(WHISPER_MODEL_ID).toBe("onnx-community/whisper-tiny");
    expect(WHISPER_SAMPLE_RATE).toBe(16000);
  });

  it("maps every host language onto a Whisper language name", () => {
    const names: Record<string, string> = {
      en: "english",
      hu: "hungarian",
      fr: "french",
      es: "spanish",
      de: "german",
      ro: "romanian",
      it: "italian",
      pt: "portuguese",
      pl: "polish",
      uk: "ukrainian",
      zh: "chinese",
      ru: "russian",
      ja: "japanese",
      ko: "korean",
      ar: "arabic",
      vi: "vietnamese",
    };
    for (const lang of LANGS) expect(whisperLanguage(lang.code)).toBe(names[lang.code]);
  });

  it("builds a Zoom chat message that carries the listen link", () => {
    const message = zoomChatMessage("https://vital-voice.onrender.com/listen/vital-team");
    expect(message).toContain("https://vital-voice.onrender.com/listen/vital-team");
    expect(message).toMatch(/earbuds/i);
    expect(message).toMatch(/Mute Zoom/i);
    const withRooms = zoomChatMessage("https://vital-voice.onrender.com/listen/vital-team", ["en", "hu", "es"]);
    expect(withRooms).toContain("https://vital-voice.onrender.com/listen/vital-team?lang=en");
    expect(withRooms).toContain("https://vital-voice.onrender.com/listen/vital-team?lang=hu");
    expect(withRooms).toContain("Hungarian (Magyar)");
    expect(withRooms).toContain("https://vital-voice.onrender.com/listen/vital-team?lang=es");
    expect(withRooms).toMatch(/Mute Zoom/i);
  });

  it("drops Whisper silence hallucinations and keeps a real thank-you", () => {
    expect(normalizeWhisperText("  Thanks for watching. ")).toBe("");
    expect(normalizeWhisperText("you")).toBe("");
    expect(normalizeWhisperText("Thank you.")).toBe("Thank you.");
    expect(normalizeWhisperText("  hello   Vital Health  ")).toBe("hello Vital Health");
  });

  it("mixes, measures, and resamples pcm without keeping the original buffer", () => {
    const mixed = downmixChannels([new Float32Array([0, 2]), new Float32Array([2, 0])]);
    expect(Array.from(mixed)).toEqual([1, 1]);
    expect(rmsFloat(new Float32Array([0, 0]))).toBe(0);
    expect(levelFromRms(0)).toBe(0);
    expect(levelFromRms(1)).toBe(1);
    const same = new Float32Array([0, 10]);
    expect(resampleLinear(same, 16000, 16000)).toBe(same);
    const stretched = resampleLinear(same, 2, 4);
    expect(Array.from(stretched)).toEqual([0, 5, 10, 10]);
    expect(Array.from(mergeFloat32([new Float32Array([1]), new Float32Array([2, 3])]))).toEqual([1, 2, 3]);
    expect(shouldTranscribe(1000, 16000, 320)).toBe(false);
    expect(shouldTranscribe(16000, 16000, 320)).toBe(true);
  });

  it("cuts a tab phrase after a pause, keeps a little pre-roll, and drops a blip", () => {
    const buffer = createTabPhraseBuffer(16000, 1000);
    const quiet = buffer.push(new Float32Array([0.25]), 0.001, 0);
    expect(quiet.cut).toBeNull();
    expect(quiet.hearing).toBe(false);

    const started = buffer.push(new Float32Array([0.5]), 0.05, 10);
    expect(started.hearing).toBe(true);
    buffer.push(new Float32Array([0.5]), 0.05, 400);
    buffer.push(new Float32Array([0]), 0.001, 500);
    const ended = buffer.push(new Float32Array([0]), 0.001, 500 + TAB_VAD.silenceMs);
    expect(ended.cut?.event).toBe("end");
    expect(ended.hearing).toBe(false);
    expect(ended.cut?.samples[0]).toBeCloseTo(0.25);

    const blip = createTabPhraseBuffer(16000);
    blip.push(new Float32Array([1]), 0.05, 0);
    blip.push(new Float32Array([0]), 0.001, 100);
    const cancelled = blip.push(new Float32Array([0]), 0.001, 100 + TAB_VAD.silenceMs);
    expect(cancelled.cut).toBeNull();
    expect(cancelled.hearing).toBe(false);

    const held = createTabPhraseBuffer(16000);
    held.push(new Float32Array([1]), 0.05, 0);
    held.push(new Float32Array([1]), 0.05, TAB_VAD.maxSpeechMs - 1);
    const forced = held.push(new Float32Array([1]), 0.05, TAB_VAD.maxSpeechMs);
    expect(forced.cut?.event).toBe("force-end");
  });

  it("describes model download progress and a failed download without a paid fallback", () => {
    expect(whisperProgressLabel("progress_total", 41.2)).toMatch(/41%/);
    expect(whisperProgressLabel("ready")).toBeNull();
    expect(whisperLoadError("Failed to fetch")).toMatch(/download/i);
    expect(whisperLoadError("Failed to fetch")).toMatch(/microphone/i);
    expect(TAB_BACKLOG).toMatch(/catching up/i);
  });
});

describe("zoom setup guide", () => {
  it("covers the speaker, the tab-audio path, the free cables, and the timing tips", () => {
    const text = zoomGuideText();
    expect(text).toMatch(/You are the speaker on Zoom/);
    expect(text).toMatch(/\/listen\//);
    expect(text).toMatch(/earbuds/i);
    expect(text).toMatch(/Zoom volume/i);
    expect(text).toMatch(/Someone else is speaking on Zoom/);
    expect(text).toMatch(/Share tab audio/);
    expect(text).toMatch(/BlackHole/);
    expect(text).toMatch(/VB-Cable/);
    expect(text).toMatch(/Safari/);
    expect(text).toMatch(/Firefox/);
    expect(text).toMatch(/4–6 seconds/);
    expect(text).toMatch(/headphones or earbuds/i);
    expect(text).toMatch(/Download the transcript/i);
    expect(text).toMatch(/40 MB/);
  });
});
