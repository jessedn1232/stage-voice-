import { describe, expect, it } from "vitest";
import { selectEngines } from "../shared/engines";
import { createChainMap } from "../shared/chain";

describe("voice engines", () => {
  it("picks neural voice when a key exists and free live voice otherwise", () => {
    expect(selectEngines({ openai: false, elevenlabs: false })).toMatchObject({
      translationEngine: "google",
      voiceEngine: "edge",
      voiceLabel: "Free Live AI Voice",
    });
    expect(selectEngines({ openai: true, elevenlabs: true, voiceProvider: "auto" })).toMatchObject({
      translationEngine: "openai",
      voiceEngine: "openai",
      voiceLabel: "Neural AI Voice",
    });
    expect(selectEngines({ openai: false, elevenlabs: true }).voiceEngine).toBe("elevenlabs");
    expect(selectEngines({ openai: true, elevenlabs: true, voiceProvider: "elevenlabs" }).voiceEngine).toBe(
      "elevenlabs",
    );
  });

  it("runs room work in the order it was queued", async () => {
    const enqueue = createChainMap();
    const order: number[] = [];
    const first = enqueue("room", async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push(1);
    });
    const second = enqueue("room", async () => {
      order.push(2);
    });
    await Promise.all([first, second]);
    expect(order).toEqual([1, 2]);
  });
});
