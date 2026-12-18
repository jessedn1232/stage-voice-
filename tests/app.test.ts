import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createApp, type AppDeps } from "../server/app";
import { LANGS } from "../shared/languages";
import { demoPhrase } from "../shared/phrasebook";
import type { ServerMessage, WireSegment } from "../shared/wire";

const BRANDS = ["Vital Health", "VitalHealth Global", "Vital Sense", "Elite Pack", "Diamond"] as const;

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

  it("answers a lightweight keep-awake probe", async () => {
    const healthz = await fetch(`${app.base}/healthz`);
    expect(healthz.status).toBe(200);
    expect(healthz.headers.get("content-type")).toContain("text/plain");
    expect(await healthz.text()).toBe("ok");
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

  it("translates the demo phrase across every supported pair and keeps brand terms", async () => {
    for (const source of LANGS) {
      for (const target of LANGS) {
        if (source.code === target.code) continue;
        const response = await fetch(`${app.base}/api/interpret`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: demoPhrase(source.code), sourceLang: source.code, targetLang: target.code }),
        });
        expect(response.status, `${source.code}->${target.code}`).toBe(200);
        const body = (await response.json()) as { segment: WireSegment };
        expect(body.segment.translatedText, `${source.code}->${target.code}`).toBe(demoPhrase(target.code));
        for (const term of BRANDS) expect(body.segment.translatedText).toContain(term);
      }
    }
  });

  it("lets a listener hear a language other than the room default", async () => {
    const created = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceLang: "de", targetLang: "ro" }),
    });
    expect(created.status).toBe(201);
    const room = (await created.json()) as { code: string; sourceLang: string; targetLang: string };
    expect(room.sourceLang).toBe("de");
    expect(room.targetLang).toBe("ro");

    const changed = await fetch(`${app.base}/api/rooms/${room.code}/languages`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceLang: "fr", targetLang: "es" }),
    });
    expect(changed.status).toBe(200);

    const uttered = await fetch(`${app.base}/api/rooms/${room.code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: demoPhrase("fr") }),
    });
    const broadcast = (await uttered.json()) as { segment: WireSegment };
    expect(uttered.status).toBe(200);
    expect(broadcast.segment.translatedText).toBe(demoPhrase("es"));

    const heard = await fetch(`${app.base}/api/hear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: broadcast.segment.sourceText,
        sourceLang: "fr",
        targetLang: "ro",
        glossary: [...BRANDS],
      }),
    });
    const body = (await heard.json()) as { text: string; lang: string; voiceEngine: string };
    expect(heard.status).toBe(200);
    expect(body.lang).toBe("ro");
    expect(body.text).toBe(demoPhrase("ro"));
    expect(body.voiceEngine).toBe("browser");
    for (const term of BRANDS) expect(body.text).toContain(term);

    const original = await fetch(`${app.base}/api/hear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: demoPhrase("fr"), sourceLang: "fr", targetLang: "fr" }),
    });
    const same = (await original.json()) as { text: string; lang: string };
    expect(original.status).toBe(200);
    expect(same.lang).toBe("fr");
    expect(same.text).toBe(demoPhrase("fr"));

    const rejected = await fetch(`${app.base}/api/hear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello", sourceLang: "en", targetLang: "sv" }),
    });
    expect(rejected.status).toBe(400);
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

  it("renders listener audio for French, Spanish, German, and Romanian without translating brand terms", async () => {
    const spoken: string[] = [];
    const base = app.base;
    for (const lang of ["fr", "es", "de", "ro"] as const) {
      const response = await fetch(`${base}/api/hear`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "The Elite Pack helps Diamond members of Vital Health.",
          sourceLang: "en",
          targetLang: lang,
          glossary: ["Elite Pack", "Diamond", "Vital Health", "VitalHealth Global", "Vital Sense"],
        }),
      });
      const body = (await response.json()) as { text: string; lang: string; voiceEngine: string; audioUrl: string };
      expect(response.status, lang).toBe(200);
      expect(body.lang).toBe(lang);
      expect(body.voiceEngine).toBe("edge");
      expect(body.text).toContain("Elite Pack");
      expect(body.text).toContain("Diamond");
      expect(body.text).toContain("Vital Health");
      expect(body.text).not.toContain("ZGLOSSARY");
      expect(body.audioUrl).toMatch(/^\/api\/audio\//);
      spoken.push(body.audioUrl);
    }
    const again = await fetch(`${base}/api/hear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "The Elite Pack helps Diamond members of Vital Health.",
        sourceLang: "en",
        targetLang: "fr",
        glossary: ["Elite Pack", "Diamond", "Vital Health", "VitalHealth Global", "Vital Sense"],
      }),
    });
    const cached = (await again.json()) as { audioUrl: string };
    expect(cached.audioUrl).toBe(spoken[0]);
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

describe("transcript, questions, and permanent rooms", () => {
  const ctx = listen();
  let app: Awaited<typeof ctx>;

  beforeAll(async () => {
    app = await ctx;
  });

  afterAll(async () => {
    await app.close();
  });

  it("keeps a named room for the same host and blocks a different host", async () => {
    const secret = "host-secret-vital-1";
    const created = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-host-secret": secret },
      body: JSON.stringify({ code: "vital-team", sourceLang: "en", targetLang: "hu", hostSecret: secret }),
    });
    expect(created.status).toBe(201);
    const room = (await created.json()) as { code: string; joinPath: string };
    expect(room.code).toBe("vital-team");
    expect(room.joinPath).toBe("/listen/vital-team");

    const reclaimed = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-host-secret": secret },
      body: JSON.stringify({ code: "Vital Team", hostSecret: secret }),
    });
    expect(reclaimed.status).toBe(200);

    const clash = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-host-secret": "another-host-secret" },
      body: JSON.stringify({ code: "vital-team" }),
    });
    expect(clash.status).toBe(409);
    const missing = await fetch(`${app.base}/api/rooms/not-open-yet`);
    expect(missing.status).toBe(404);
  });

  it("downloads a transcript with an extractive summary in the original and in Hungarian", async () => {
    const secret = "host-secret-notes-11";
    const created = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-host-secret": secret },
      body: JSON.stringify({ code: "vital-notes", hostSecret: secret }),
    });
    expect(created.status).toBe(201);
    const uttered = await fetch(`${app.base}/api/rooms/vital-notes/utterance`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-host-secret": secret },
      body: JSON.stringify({ text: demoPhrase("en") }),
    });
    expect(uttered.status).toBe(200);

    const original = await fetch(`${app.base}/api/rooms/vital-notes/transcript?lang=original&format=txt`);
    expect(original.status).toBe(200);
    expect(original.headers.get("content-disposition")).toContain("vital-voice-vital-notes-original.txt");
    const text = await original.text();
    expect(text).toContain("Summary");
    expect(text).toContain("disappears when the room ends or the server restarts");
    expect(text).toContain("Vital Health");
    expect(text).toContain("Elite Pack");

    const hungarian = await fetch(`${app.base}/api/rooms/vital-notes/transcript?format=md&lang=hu`);
    const markdown = await hungarian.text();
    expect(hungarian.status).toBe(200);
    expect(markdown).toContain("## Summary");
    expect(markdown).toContain("Üdvözöljük");

    const srt = await fetch(`${app.base}/api/rooms/vital-notes/transcript?format=srt&lang=original`);
    expect(await srt.text()).toContain("-->");
  });

  it("translates a listener question for the host and rate limits the next one", async () => {
    const created = await (
      await fetch(`${app.base}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).json() as { code: string };

    const ws = new WebSocket(`${app.base.replace("http", "ws")}/ws?room=${created.code}&role=host`);
    const live = collect(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });

    const listener = new WebSocket(`${app.base.replace("http", "ws")}/ws?room=${created.code}&role=listener`);
    await new Promise<void>((resolve, reject) => {
      listener.once("open", () => resolve());
      listener.once("error", reject);
    });
    listener.send(JSON.stringify({ type: "hear", lang: "fr" }));
    const tally = await live.waitFor(
      (message) => message.type === "listeners" && message.byLanguage.some((item) => item.lang === "fr" && item.count === 1),
    );
    expect(tally.type).toBe("listeners");

    const asked = await fetch(`${app.base}/api/rooms/${created.code}/questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Köszönöm.", lang: "hu", listenerId: "listener-1" }),
    });
    expect(asked.status).toBe(201);
    const body = (await asked.json()) as { question: { id: string; text: string; translatedText: string; status: string } };
    expect(body.question.text).toBe("Köszönöm.");
    expect(body.question.translatedText).toBe("Thank you.");
    const pushed = await live.waitFor((message) => message.type === "question");
    expect(pushed.type).toBe("question");

    const limited = await fetch(`${app.base}/api/rooms/${created.code}/questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Köszönöm.", lang: "hu", listenerId: "listener-1" }),
    });
    expect(limited.status).toBe(429);

    const tooLong = await fetch(`${app.base}/api/rooms/${created.code}/questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(281), lang: "en", listenerId: "listener-2" }),
    });
    expect(tooLong.status).toBe(400);

    const answered = await fetch(`${app.base}/api/rooms/${created.code}/questions/${body.question.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "answered" }),
    });
    expect(answered.status).toBe(200);
    const update = (await answered.json()) as { question: { status: string } };
    expect(update.question.status).toBe("answered");

    ws.close();
    listener.close();
  });

  it("updates language rooms and live listener counts as people join, switch, and leave", async () => {
    const created = await fetch(`${app.base}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceLang: "en", targetLang: "hu", languageRooms: ["en", "hu", "es", "fr", "de", "ro"] }),
    });
    expect(created.status).toBe(201);
    const room = (await created.json()) as { code: string; languageRooms: string[] };
    expect(room.languageRooms).toEqual(["en", "hu", "fr", "es", "de", "ro"]);

    const ws = new WebSocket(`${app.base.replace("http", "ws")}/ws?room=${room.code}&role=host`);
    const live = collect(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });

    const updated = await fetch(`${app.base}/api/rooms/${room.code}/language-rooms`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ languages: ["es", "it", "nope"] }),
    });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as { languageRooms: string[] }).languageRooms).toEqual(["en", "hu", "es", "it"]);
    const configured = await live.waitFor(
      (message) => message.type === "config" && message.languageRooms?.includes("it") === true,
    );
    expect(configured.type === "config" && configured.languageRooms).toEqual(["en", "hu", "es", "it"]);

    const rejected = await fetch(`${app.base}/api/rooms/${room.code}/language-rooms`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ languages: "es" }),
    });
    expect(rejected.status).toBe(400);

    async function openListener() {
      const socket = new WebSocket(`${app.base.replace("http", "ws")}/ws?room=${room.code}&role=listener`);
      await new Promise<void>((resolve, reject) => {
        socket.once("open", () => resolve());
        socket.once("error", reject);
      });
      return socket;
    }

    async function latestListeners(predicate: (message: Extract<ServerMessage, { type: "listeners" }>) => boolean) {
      const started = Date.now();
      while (Date.now() - started < 4000) {
        const last = [...live.messages].reverse().find((message) => message.type === "listeners");
        if (last && last.type === "listeners" && predicate(last)) return last;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`listener counts did not match ${JSON.stringify(live.messages.filter((message) => message.type === "listeners"))}`);
    }

    const spanish = await openListener();
    const german = await openListener();
    spanish.send(JSON.stringify({ type: "hear", lang: "es" }));
    german.send(JSON.stringify({ type: "hear", lang: "de" }));
    const joined = await latestListeners(
      (message) =>
        message.listenerCount === 2 &&
        message.byLanguage.some((item) => item.lang === "es" && item.count === 1) &&
        message.byLanguage.some((item) => item.lang === "de" && item.count === 1),
    );
    expect(joined.listenerCount).toBe(2);

    spanish.send(JSON.stringify({ type: "hear", lang: "fr" }));
    const switched = await latestListeners(
      (message) =>
        message.byLanguage.some((item) => item.lang === "fr" && item.count === 1) &&
        !message.byLanguage.some((item) => item.lang === "es"),
    );
    expect(switched.byLanguage.some((item) => item.lang === "de" && item.count === 1)).toBe(true);

    spanish.send(JSON.stringify({ type: "hear", lang: null }));
    await latestListeners(
      (message) => message.listenerCount === 2 && message.byLanguage.length === 1 && message.byLanguage[0]?.lang === "de",
    );

    german.close();
    await latestListeners((message) => message.listenerCount === 1 && message.byLanguage.length === 0);
    spanish.close();
    await latestListeners((message) => message.listenerCount === 0);
    ws.close();
  });
});

describe("cached female and male voices", () => {
  const calls: string[] = [];
  const ctx = listen({
    freeProviders: true,
    translateFree: async (text) => ({ text: `hu ${text}`, engine: "google" }),
    freeSpeak: async (_text, _lang, voice) => {
      calls.push(voice ?? "default");
      return { engine: "edge", audio: Buffer.from(voice ?? "default") };
    },
  });
  let app: Awaited<typeof ctx>;

  beforeAll(async () => {
    app = await ctx;
  });

  afterAll(async () => {
    await app.close();
  });

  it("speaks each voice once and reuses the audio for the next listener", async () => {
    const body = {
      text: "Please welcome the guests tonight.",
      sourceLang: "en",
      targetLang: "hu",
      glossary: ["Vital Health"],
    };
    const female = await fetch(`${app.base}/api/hear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, voice: "female" }),
    });
    const again = await fetch(`${app.base}/api/hear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, voice: "female" }),
    });
    const male = await fetch(`${app.base}/api/hear`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, voice: "male" }),
    });
    const first = (await female.json()) as { audioUrl: string; text: string };
    const second = (await again.json()) as { audioUrl: string };
    const third = (await male.json()) as { audioUrl: string; voiceEngine: string };
    expect(female.status).toBe(200);
    expect(first.text).toContain("hu ");
    expect(second.audioUrl).toBe(first.audioUrl);
    expect(third.audioUrl).not.toBe(first.audioUrl);
    expect(third.voiceEngine).toBe("edge");
    expect(calls.filter((voice) => voice === "hu-HU-NoemiNeural")).toHaveLength(1);
    expect(calls.filter((voice) => voice === "hu-HU-TamasNeural")).toHaveLength(1);
  });
});
