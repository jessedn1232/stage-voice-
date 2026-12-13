import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createApp, type AppDeps } from "../server/app";
import { demoPhrase } from "../shared/phrasebook";
import type { ServerMessage, WireSegment } from "../shared/wire";

async function listen(deps: AppDeps = {}) {
  const created = createApp({ env: {}, freeProviders: false, ...deps });
  await new Promise<void>((resolve) => {
    created.server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = created.server.address() as AddressInfo;
  return { ...created, base: `http://127.0.0.1:${address.port}` };
}

function collect(ws: WebSocket) {
  const messages: ServerMessage[] = [];
  ws.on("message", (data) => {
    messages.push(JSON.parse(data.toString()) as ServerMessage);
  });
  return {
    messages,
    async waitFor(predicate: (message: ServerMessage) => boolean) {
      const started = Date.now();
      while (Date.now() - started < 4000) {
        const found = messages.find(predicate);
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`no matching socket message in ${JSON.stringify(messages)}`);
    },
  };
}

describe("broadcast server", () => {
  const ctx = listen();
  let app: Awaited<typeof ctx>;

  beforeAll(async () => {
    app = await ctx;
  });

  afterAll(async () => {
    await app.close();
  });

  it("reports free live voice when no keys are set", async () => {
    const health = (await (await fetch(`${app.base}/api/health`)).json()) as { voiceLabel: string; voiceEngine: string };
    expect(health.voiceLabel).toBe("Free Live AI Voice");
    expect(health.voiceEngine).toBe("edge");
  });

  it("creates a room, counts a listener, and broadcasts the demo translation", async () => {
    const created = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceLang: "en", targetLang: "hu" }),
    });
    expect(created.status).toBe(201);
    const room = (await created.json()) as { code: string; joinPath: string; glossary: string[] };
    expect(room.joinPath).toBe(`/listen/${room.code}`);
    expect(room.glossary).toContain("VitalHealth Global");

    const ws = new WebSocket(`${app.base.replace("http", "ws")}/ws?room=${room.code}&role=listener`);
    const live = collect(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    const state = await live.waitFor((message) => message.type === "state");
    expect(state.type).toBe("state");
    if (state.type === "state") expect(state.listenerCount).toBe(1);

    const uttered = await fetch(`${app.base}/api/rooms/${room.code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: demoPhrase("en") }),
    });
    expect(uttered.status).toBe(200);
    const body = (await uttered.json()) as { segment: WireSegment };
    expect(body.segment.translatedText).toContain("Üdvözöljük");
    expect(body.segment.translatedText).toContain("Vital Health");
    expect(body.segment.translatedText).toContain("Elite Pack");
    expect(body.segment.translatedText).toContain("Vital Sense");
    expect(body.segment.translatedText).toContain("Diamond");
    expect(body.segment.translatedText).toContain("VitalHealth Global");
    expect(body.segment.voiceEngine).toBe("browser");
    expect(body.segment.audioUrl).toBeNull();

    const pushed = await live.waitFor((message) => message.type === "segment");
    expect(pushed.type).toBe("segment");
    if (pushed.type === "segment") expect(pushed.segment.translatedText).toContain("Üdvözöljük");

    const paused = await fetch(`${app.base}/api/rooms/${room.code}/control`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paused: true }),
    });
    expect(paused.status).toBe(200);
    const blocked = await fetch(`${app.base}/api/rooms/${room.code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Thank you." }),
    });
    expect(blocked.status).toBe(409);

    ws.close();
    const started = Date.now();
    let listeners = 1;
    while (Date.now() - started < 2000) {
      const current = (await (await fetch(`${app.base}/api/rooms/${room.code}`)).json()) as { listenerCount: number };
      listeners = current.listenerCount;
      if (listeners === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    expect(listeners).toBe(0);
  });

  it("translates the same demo phrase through the 1-on-1 endpoint", async () => {
    const response = await fetch(`${app.base}/api/interpret`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: demoPhrase("hu"), sourceLang: "hu", targetLang: "en" }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { segment: WireSegment };
    expect(body.segment.translatedText).toBe(demoPhrase("en"));
  });

  it("refuses free speech in offline mode", async () => {
    const created = await (
      await fetch(`${app.base}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).json() as { code: string };
    const response = await fetch(`${app.base}/api/rooms/${created.code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "xyzzy plugh from the quarterly forecast" }),
    });
    expect(response.status).toBe(422);
  });
});

describe("neural path with injected providers", () => {
  const ctx = listen({
    env: { OPENAI_API_KEY: "test-key", VOICE_PROVIDER: "auto" },
    complete: async (_system, user) =>
      user.toLowerCase().includes("thank you") ? "Köszönöm." : user.replace("helps", "segít"),
    synthesize: async () => ({ engine: "openai", audio: Buffer.from("fake-mp3"), contentType: "audio/mpeg" }),
    transcribe: async () => "Thank you.",
  });
  let app: Awaited<typeof ctx>;

  beforeAll(async () => {
    app = await ctx;
  });

  afterAll(async () => {
    await app.close();
  });

  it("labels the room as neural and preserves brand terms", async () => {
    const health = (await (await fetch(`${app.base}/api/health`)).json()) as { voiceLabel: string; voiceEngine: string };
    expect(health.voiceLabel).toBe("Neural AI Voice");
    expect(health.voiceEngine).toBe("openai");

    const room = (await (
      await fetch(`${app.base}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ glossary: ["Elite Pack", "Diamond", "Vital Health"] }),
      })
    ).json()) as { code: string };

    const response = await fetch(`${app.base}/api/rooms/${room.code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "The Elite Pack helps Diamond members of Vital Health." }),
    });
    const body = (await response.json()) as { segment: WireSegment };
    expect(response.status).toBe(200);
    expect(body.segment.translatedText).toContain("Elite Pack");
    expect(body.segment.translatedText).toContain("Diamond");
    expect(body.segment.translatedText).toContain("Vital Health");
    expect(body.segment.translatedText).toContain("segít");
    expect(body.segment.translatedText).not.toContain("ZGLOSSARY");
    expect(body.segment.audioUrl).toMatch(/^\/api\/audio\//);
    const audio = await fetch(`${app.base}${body.segment.audioUrl}`);
    expect(audio.headers.get("content-type")).toContain("audio/mpeg");
    expect(Buffer.from(await audio.arrayBuffer()).toString()).toBe("fake-mp3");
  });

  it("transcribes an uploaded clip before translating it", async () => {
    const room = (await (
      await fetch(`${app.base}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).json()) as { code: string };
    const response = await fetch(`${app.base}/api/rooms/${room.code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": "audio/webm" },
      body: Buffer.alloc(400, 1),
    });
    const body = (await response.json()) as { segment: WireSegment };
    expect(response.status).toBe(200);
    expect(body.segment.sourceText).toBe("Thank you.");
    expect(body.segment.translatedText).toBe("Köszönöm.");
  });
});

describe("free live translation and voice", () => {
  const ctx = listen({
    freeProviders: true,
    translateFree: async (text) => ({
      text: text.replace(/ZGLOSSARY\d+Z/g, (token) => `${token}-et`).replace("helps", "segít"),
      engine: "google",
    }),
    freeSpeak: async () => ({ engine: "edge", audio: Buffer.from("free-mp3") }),
  });
  let app: Awaited<typeof ctx>;

  beforeAll(async () => {
    app = await ctx;
  });

  afterAll(async () => {
    await app.close();
  });

  it("translates arbitrary speech, keeps glossary terms, and serves neural audio", async () => {
    const health = (await (await fetch(`${app.base}/api/health`)).json()) as { voiceLabel: string; voiceEngine: string };
    expect(health.voiceLabel).toBe("Free Live AI Voice");
    expect(health.voiceEngine).toBe("edge");

    const response = await fetch(`${app.base}/api/interpret`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "The Elite Pack helps Diamond members of Vital Health and Vital Sense.",
        sourceLang: "en",
        targetLang: "hu",
        glossary: ["Elite Pack", "Diamond", "Vital Health", "Vital Sense"],
      }),
    });
    const body = (await response.json()) as { segment: WireSegment };
    expect(response.status).toBe(200);
    expect(body.segment.translationEngine).toBe("google");
    expect(body.segment.voiceEngine).toBe("edge");
    expect(body.segment.translatedText).toContain("Elite Pack");
    expect(body.segment.translatedText).toContain("Diamond");
    expect(body.segment.translatedText).toContain("Vital Health");
    expect(body.segment.translatedText).toContain("Vital Sense");
    expect(body.segment.translatedText).toContain("segít");
    expect(body.segment.translatedText).not.toContain("ZGLOSSARY");
    expect(body.segment.audioUrl).toMatch(/^\/api\/audio\//);
    const audio = await fetch(`${app.base}${body.segment.audioUrl}`);
    expect(audio.headers.get("content-type")).toContain("audio/mpeg");
    expect(Buffer.from(await audio.arrayBuffer()).toString()).toBe("free-mp3");
  });
});

describe("free voice falls back without breaking playback", () => {
  const ctx = listen({
    freeProviders: true,
    translateFree: async () => ({ text: "Köszönöm szépen.", engine: "mymemory" }),
    freeSpeak: async () => {
      throw new Error("tts down");
    },
  });
  let app: Awaited<typeof ctx>;

  beforeAll(async () => {
    app = await ctx;
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns the translation with browser speech when neural TTS fails", async () => {
    const response = await fetch(`${app.base}/api/interpret`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Thanks everyone for coming tonight.", sourceLang: "en", targetLang: "hu" }),
    });
    const body = (await response.json()) as { segment: WireSegment };
    expect(response.status).toBe(200);
    expect(body.segment.translatedText).toBe("Köszönöm szépen.");
    expect(body.segment.voiceEngine).toBe("browser");
    expect(body.segment.audioUrl).toBeNull();
    const health = (await (await fetch(`${app.base}/api/health`)).json()) as { voiceLabel: string };
    expect(health.voiceLabel).toBe("Browser Fallback");
  });
});
