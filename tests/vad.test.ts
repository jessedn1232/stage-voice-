import { describe, expect, it } from "vitest";
import { createVadState, vadStep, type VadConfig } from "../shared/vad";

const config: VadConfig = {
  startRms: 0.05,
  stopRms: 0.03,
  minSpeechMs: 300,
  silenceMs: 400,
  maxSpeechMs: 1000,
};

describe("voice activity", () => {
  it("starts on speech and ends after a short silence", () => {
    let step = vadStep(createVadState(), 0.01, 0, config);
    expect(step.event).toBeNull();
    step = vadStep(step.state, 0.1, 10, config);
    expect(step.event).toBe("start");
    step = vadStep(step.state, 0.08, 400, config);
    expect(step.event).toBeNull();
    step = vadStep(step.state, 0.01, 420, config);
    expect(step.event).toBeNull();
    step = vadStep(step.state, 0.01, 820, config);
    expect(step.event).toBe("end");
  });

  it("cancels a blip and force-ends a long phrase", () => {
    let step = vadStep(createVadState(), 0.2, 0, config);
    step = vadStep(step.state, 0.01, 40, config);
    step = vadStep(step.state, 0.01, 440, config);
    expect(step.event).toBe("cancel");

    step = vadStep(createVadState(), 0.2, 0, config);
    step = vadStep(step.state, 0.2, 1000, config);
    expect(step.event).toBe("force-end");
  });
});
