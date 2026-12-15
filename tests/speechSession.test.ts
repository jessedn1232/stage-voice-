import { describe, expect, it } from "vitest";
import { LANGS, speechTag } from "../shared/languages";
import {
  openSpeechSession,
  opensDeviceCapture,
  speechErrorMessage,
  type SpeechRecognitionLike,
  type SpeechResultEvent,
} from "../shared/speechSession";

function result(items: { transcript: string; isFinal: boolean }[]): SpeechResultEvent {
  const rows = items.map((item) => Object.assign([{ transcript: item.transcript }], { isFinal: item.isFinal }));
  return { results: Object.assign(rows, { length: rows.length }) };
}

class FakeRecognition implements SpeechRecognitionLike {
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: ((event: SpeechResultEvent) => void) | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  starts = 0;
  aborted = false;
  start() {
    this.starts += 1;
  }
  stop() {
    this.aborted = true;
  }
  abort() {
    this.aborted = true;
  }
}

describe("microphone capture", () => {
  it("sets the recognizer to the BCP-47 tag for every supported language", () => {
    for (const lang of LANGS) {
      const rec = new FakeRecognition();
      const session = openSpeechSession(rec, {
        langTag: speechTag(lang.code),
        schedule: () => 1,
        clear: () => undefined,
        onInterim: () => undefined,
        onPhrase: () => undefined,
        onError: () => undefined,
        onHearing: () => undefined,
      });
      expect(session.start()).toBe(true);
      expect(rec.lang).toBe(lang.tag);
      session.stop();
    }
  });

  it("does not open the device while browser speech recognition is active", () => {
    expect(opensDeviceCapture("browser")).toBe(false);
    expect(opensDeviceCapture("neural")).toBe(true);
  });

  it("names the iOS speech errors instead of failing silently", () => {
    expect(speechErrorMessage("not-allowed")?.fatal).toBe(true);
    expect(speechErrorMessage("service-not-allowed")?.message).toMatch(/iPhone|Dictation/i);
    expect(speechErrorMessage("audio-capture")?.fatal).toBe(true);
    expect(speechErrorMessage("no-speech")?.fatal).toBe(false);
    expect(speechErrorMessage("no-speech")?.message).toMatch(/No speech/);
    expect(speechErrorMessage("aborted")).toBeNull();
  });

  it("starts synchronously, shows interim text, flushes on end, and restarts", () => {
    const rec = new FakeRecognition();
    const interim: string[] = [];
    const phrases: string[] = [];
    let clock = 1_000;
    const session = openSpeechSession(rec, {
      langTag: "en-US",
      now: () => clock,
      schedule: () => 1,
      clear: () => undefined,
      onInterim: (text) => interim.push(text),
      onPhrase: (text) => phrases.push(text),
      onError: () => undefined,
      onHearing: () => undefined,
    });
    expect(session.start()).toBe(true);
    expect(rec.starts).toBe(1);
    expect(rec.continuous).toBe(true);
    expect(rec.interimResults).toBe(true);
    expect(rec.lang).toBe("en-US");

    rec.onresult?.(result([{ transcript: "welcome Vital Health", isFinal: false }]));
    expect(interim.at(-1)).toBe("welcome Vital Health");
    expect(phrases).toEqual([]);

    rec.onend?.();
    expect(phrases).toEqual(["welcome Vital Health"]);
    expect(interim.at(-1)).toBe("");
    expect(rec.starts).toBe(2);
    session.stop();
    expect(rec.aborted).toBe(true);
  });

  it("stops after a permission error and keeps listening after no-speech", () => {
    const blocked = new FakeRecognition();
    const errors: string[] = [];
    let fatal = 0;
    const blockedSession = openSpeechSession(blocked, {
      langTag: "hu-HU",
      schedule: () => 1,
      clear: () => undefined,
      onInterim: () => undefined,
      onPhrase: () => undefined,
      onError: (message) => errors.push(message),
      onFatal: () => {
        fatal += 1;
      },
      onHearing: () => undefined,
    });
    blockedSession.start();
    blocked.onerror?.({ error: "not-allowed" });
    blocked.onend?.();
    expect(errors[0]).toMatch(/permission/i);
    expect(fatal).toBe(1);
    expect(blocked.starts).toBe(1);

    const quiet = new FakeRecognition();
    const notices: string[] = [];
    const quietSession = openSpeechSession(quiet, {
      langTag: "en-US",
      schedule: () => 1,
      clear: () => undefined,
      onInterim: () => undefined,
      onPhrase: () => undefined,
      onError: (message) => notices.push(message),
      onFatal: () => {
        throw new Error("no-speech must keep the microphone on");
      },
      onHearing: () => undefined,
    });
    quietSession.start();
    quiet.onerror?.({ error: "no-speech" });
    quiet.onend?.();
    expect(notices[0]).toMatch(/No speech/);
    expect(quiet.starts).toBe(2);
    quietSession.stop();
    blockedSession.stop();
  });

  it("does not leave the microphone running after audio-capture", () => {
    class CaptureFail extends FakeRecognition {
      override start() {
        super.start();
        this.onerror?.({ error: "audio-capture" });
      }
    }
    const rec = new CaptureFail();
    const errors: string[] = [];
    const phrases: string[] = [];
    const interim: string[] = [];
    let fatal = 0;
    const session = openSpeechSession(rec, {
      langTag: "en-US",
      schedule: () => 1,
      clear: () => undefined,
      onInterim: (text) => interim.push(text),
      onPhrase: (text) => phrases.push(text),
      onError: (message) => errors.push(message),
      onFatal: () => {
        fatal += 1;
      },
      onHearing: () => undefined,
    });
    expect(session.start()).toBe(false);
    expect(fatal).toBe(1);
    expect(errors[0]).toMatch(/No microphone was captured/);
    expect(errors[0]).toMatch(/Zoom/);
    rec.onend?.();
    rec.onresult?.(result([{ transcript: "welcome Vital Health", isFinal: true }]));
    expect(rec.starts).toBe(1);
    expect(phrases).toEqual([]);
    expect(interim).toEqual([]);
    session.stop();
  });

  it("does not restart recognition while translated audio is playing", () => {
    const rec = new FakeRecognition();
    const session = openSpeechSession(rec, {
      langTag: "en-US",
      schedule: () => 1,
      clear: () => undefined,
      onInterim: () => undefined,
      onPhrase: () => undefined,
      onError: () => undefined,
      onHearing: () => undefined,
    });
    session.start();
    expect(rec.starts).toBe(1);
    session.hold();
    rec.onend?.();
    expect(rec.starts).toBe(1);
    expect(session.release()).toBe(true);
    expect(rec.starts).toBe(2);
    session.stop();
  });
});
