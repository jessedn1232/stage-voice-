import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import type { WireSegment } from "../shared/wire";

const mockEnv = {
  VITAL_VOICE_MOCK: "1",
  VITAL_VOICE_MOCK_TRANSLATE_MS: "0",
  VITAL_VOICE_MOCK_TTS_MS: "0",
  VITAL_VOICE_MOCK_AUDIO_BYTES: "256",
};

async function start(env: NodeJS.ProcessEnv) {
  const created = createApp({ env });
  await new Promise<void>((resolve) => {
    created.server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = created.server.address() as AddressInfo;
  return { ...created, base: `http://127.0.0.1:${address.port}` };
}

interface MockStats {
  mock: boolean;
  translateCalls: number;
  ttsCalls: number;
}

describe("mock translation and voice", () => {
  const ctx = start(mockEnv);
  let app: Awaited<typeof ctx>;

  beforeAll(async () => {
    app = await ctx;
  });

  afterAll(async () => {
    await app.close();
  });

  it("counts one translation and one voice clip per language, including concurrent listeners", async () => {
    const created = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceLang: "en", targetLang: "hu" }),
    });
    const room = (await created.json()) as { code: string; glossary: string[] };
    expect(created.status).toBe(201);

    const before = (await (await fetch(`${app.base}/api/mock-stats`)).json()) as MockStats;
    const uttered = await fetch(`${app.base}/api/rooms/${room.code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello from the capacity probe number one." }),
    });
    const broadcast = (await uttered.json()) as { segment: WireSegment };
    expect(uttered.status).toBe(200);
    expect(broadcast.segment.translatedText).toContain("[en->hu]");
    expect(broadcast.segment.audioUrl).toMatch(/^\/api\/audio\//);

    const afterUtterance = (await (await fetch(`${app.base}/api/mock-stats`)).json()) as MockStats;
    expect(afterUtterance.translateCalls - before.translateCalls).toBe(1);
    expect(afterUtterance.ttsCalls - before.ttsCalls).toBe(1);

    const hearBody = {
      text: broadcast.segment.sourceText,
      sourceLang: "en",
      targetLang: "fr",
      glossary: room.glossary,
    };
    const heard = await Promise.all(
      [0, 1, 2].map(async () => {
        const response = await fetch(`${app.base}/api/hear`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(hearBody),
        });
        return (await response.json()) as { audioUrl: string; text: string; lang: string };
      }),
    );
    expect(new Set(heard.map((item) => item.audioUrl)).size).toBe(1);
    expect(heard[0]?.lang).toBe("fr");
    expect(heard[0]?.text).toContain("[en->fr]");
    expect(heard[0]?.audioUrl).not.toBe(broadcast.segment.audioUrl);

    const afterFrench = (await (await fetch(`${app.base}/api/mock-stats`)).json()) as MockStats;
    expect(afterFrench.translateCalls - afterUtterance.translateCalls).toBe(1);
    expect(afterFrench.ttsCalls - afterUtterance.ttsCalls).toBe(1);

    const original = await fetch(`${app.base}/api/hear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...hearBody, targetLang: "en" }),
    });
    const same = (await original.json()) as { text: string; lang: string };
    expect(original.status).toBe(200);
    expect(same.lang).toBe("en");
    expect(same.text).toBe(broadcast.segment.sourceText);

    const afterEnglish = (await (await fetch(`${app.base}/api/mock-stats`)).json()) as MockStats;
    expect(afterEnglish.translateCalls - afterFrench.translateCalls).toBe(0);
    expect(afterEnglish.ttsCalls - afterFrench.ttsCalls).toBe(1);
  });
});

describe("mock stats stay off the public server", () => {
  const ctx = start({});
  let app: Awaited<typeof ctx>;

  beforeAll(async () => {
    app = await ctx;
  });

  afterAll(async () => {
    await app.close();
  });

  it("does not expose mock stats unless the flag is set", async () => {
    const response = await fetch(`${app.base}/api/mock-stats`);
    expect(response.status).toBe(404);
  });
});
