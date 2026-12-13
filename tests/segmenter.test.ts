import { describe, expect, it } from "vitest";
import { consumeRecognition, createSegmenterState } from "../shared/segmenter";

describe("speech segmenter", () => {
  it("emits a completed sentence as soon as more words follow it", () => {
    const first = consumeRecognition(createSegmenterState(), {
      finals: "",
      interim: "Welcome to Vital Health. Today we",
      flush: "off",
    });
    expect(first.phrases).toEqual(["Welcome to Vital Health."]);
    expect(first.interim).toBe("Today we");

    const second = consumeRecognition(first.state, {
      finals: "Welcome to Vital Health. Today we introduce it.",
      interim: "",
      flush: "end",
    });
    expect(second.phrases).toEqual(["Today we introduce it."]);

    const third = consumeRecognition(second.state, {
      finals: "Welcome to Vital Health. Today we introduce it.",
      interim: "",
      flush: "end",
    });
    expect(third.phrases).toEqual([]);
  });

  it("holds a short unfinished line, then emits it when the utterance ends", () => {
    const held = consumeRecognition(createSegmenterState(), {
      finals: "",
      interim: "hi there",
      flush: "pause",
    });
    expect(held.phrases).toEqual([]);
    const ended = consumeRecognition(held.state, {
      finals: "",
      interim: "hi there",
      flush: "end",
    });
    expect(ended.phrases).toEqual(["hi there"]);
  });

  it("flushes a settled clause without waiting for punctuation", () => {
    const paused = consumeRecognition(createSegmenterState(), {
      finals: "",
      interim: "thank you everyone",
      flush: "pause",
    });
    expect(paused.phrases).toEqual(["thank you everyone"]);
    const again = consumeRecognition(paused.state, {
      finals: "",
      interim: "thank you everyone",
      flush: "pause",
    });
    expect(again.phrases).toEqual([]);
  });

  it("splits two finished sentences and cuts a long run-on", () => {
    const both = consumeRecognition(createSegmenterState(), {
      finals: "Hello. How are you?",
      interim: "",
      flush: "end",
    });
    expect(both.phrases).toEqual(["Hello.", "How are you?"]);

    const words = Array.from({ length: 20 }, (_, index) => `w${index + 1}`).join(" ");
    const cut = consumeRecognition(createSegmenterState(), { finals: "", interim: words, flush: "off" });
    expect(cut.phrases).toEqual([Array.from({ length: 12 }, (_, index) => `w${index + 1}`).join(" ")]);
    expect(cut.interim).toBe(Array.from({ length: 8 }, (_, index) => `w${index + 13}`).join(" "));
    const stable = consumeRecognition(cut.state, { finals: "", interim: words, flush: "off" });
    expect(stable.phrases).toEqual([]);
  });
});
