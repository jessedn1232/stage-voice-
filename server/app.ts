import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { createServer, type Server } from "node:http";
import express, { type Request, type Response } from "express";
import { WebSocketServer, type WebSocket } from "ws";
import { createChainMap } from "../shared/chain";
import { enginesFromEnv, type EngineSelection, type VoiceEngine } from "../shared/engines";
import { normalizeGlossary } from "../shared/glossary";
import { isLangCode, type LangCode } from "../shared/languages";
import { createRoomStore, normalizeRoomCode, type RoomStore } from "../shared/rooms";
import { translateText, type FreeTranslator } from "../shared/translate";
import type { ServerMessage, WireSegment } from "../shared/wire";
import { parseByteRange } from "./audioRange";
import { elevenSpeak } from "./elevenlabs";
import { translateFreeChain } from "./freeTranslate";
import { synthesizeFree } from "./freeVoice";
import { createMockProviders, mockProvidersEnabled } from "./mockProviders";
import { openaiComplete, openaiSpeak, openaiTranscribe } from "./openai";

export interface Synthesis {
  engine: VoiceEngine;
  audio: Buffer | null;
  contentType: string | null;
}

export interface AppDeps {
  env?: NodeJS.ProcessEnv;
  store?: RoomStore;
  /** When false, skip Google/MyMemory/Edge so unit tests stay offline. Defaults to on. */
  freeProviders?: boolean;
  complete?: (system: string, user: string) => Promise<string>;
  translateFree?: FreeTranslator;
  freeSpeak?: (text: string, lang: LangCode) => Promise<{ engine: "edge" | "google"; audio: Buffer }>;
  synthesize?: (text: string, lang: LangCode) => Promise<Synthesis>;
  transcribe?: (audio: Buffer, mime: string, lang: LangCode) => Promise<string>;
  /** Built client directory. Defaults to ./dist when that folder contains index.html. */
  staticRoot?: string;
}

interface Client {
  socket: WebSocket;
  code: string;
  role: "host" | "listener";
  id: string;
}

interface AudioFile {
  bytes: Buffer;
  type: string;
  savedAt: number;
}

const AUDIO_TTL_MS = 30 * 60 * 1000;

function applyStaticHeaders(res: Response, filePath: string) {
  const base = path.basename(filePath);
  if (base === "manifest.webmanifest" || base === "manifest.json") {
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    return;
  }
  if (base === "sw.js") {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Service-Worker-Allowed", "/");
    return;
  }
  if (base === "index.html") {
    res.setHeader("Cache-Control", "no-cache");
  }
}

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function send(socket: WebSocket, message: ServerMessage) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

export function createApp(deps: AppDeps = {}) {
  const env = deps.env ?? process.env;
  const store = deps.store ?? createRoomStore();
  const engines: EngineSelection = enginesFromEnv(env);
  const mockProviders = mockProvidersEnabled(env) ? createMockProviders(env) : null;
  const translateFreeImpl = deps.translateFree ?? mockProviders?.translate ?? translateFreeChain;
  const freeSpeakImpl = deps.freeSpeak ?? mockProviders?.speak ?? synthesizeFree;
  let voiceDegraded = false;

  function publicEngines(): EngineSelection {
    if (voiceDegraded && engines.voiceLabel === "Free Live AI Voice") {
      return { ...engines, voiceEngine: "browser", voiceLabel: "Browser Fallback" };
    }
    return engines;
  }
  const enqueue = createChainMap();
  const clients = new Set<Client>();
  const audio = new Map<string, AudioFile>();
  const audioOrder: string[] = [];
  // One translation and one voice clip per language per line, shared by every listener
  // who asked for that language. The room broadcast is a separate clip for targetLang.
  const heardCache = new Map<string, HeardPayload>();
  const heardInflight = new Map<string, Promise<HeardPayload>>();

  interface HeardPayload {
    text: string;
    lang: LangCode;
    audioUrl: string | null;
    voiceEngine: VoiceEngine;
  }

  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });
  app.use(express.json({ limit: "1mb" }));

  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws" });

  function saveAudio(bytes: Buffer, type: string): string {
    const id = randomUUID();
    audio.set(id, { bytes, type, savedAt: Date.now() });
    audioOrder.push(id);
    while (audioOrder.length > 300) {
      const oldest = audioOrder.shift();
      if (oldest) audio.delete(oldest);
    }
    return `/api/audio/${id}`;
  }

  function readAudio(id: string): AudioFile | null {
    const item = audio.get(id);
    if (!item) return null;
    if (Date.now() - item.savedAt > AUDIO_TTL_MS) {
      audio.delete(id);
      return null;
    }
    item.savedAt = Date.now();
    return item;
  }

  function broadcast(code: string, message: ServerMessage) {
    for (const client of clients) {
      if (client.code === code) send(client.socket, message);
    }
  }

  function snapshot(code: string): (ServerMessage & { type: "state" }) | null {
    const room = store.get(code);
    if (!room) return null;
    return {
      type: "state",
      listenerCount: room.listenerCount,
      paused: room.paused,
      sourceLang: room.sourceLang,
      targetLang: room.targetLang,
      glossary: room.glossary,
      segments: room.segments,
      ...publicEngines(),
    };
  }

  async function synthesize(text: string, lang: LangCode): Promise<Synthesis> {
    if (deps.synthesize) return deps.synthesize(text, lang);
    try {
      if (engines.voiceEngine === "openai") {
        const bytes = await openaiSpeak(env, text, lang);
        return { engine: "openai", audio: bytes, contentType: "audio/mpeg" };
      }
      if (engines.voiceEngine === "elevenlabs") {
        const bytes = await elevenSpeak(env, text);
        return { engine: "elevenlabs", audio: bytes, contentType: "audio/mpeg" };
      }
      if (deps.freeProviders !== false) {
        const spoken = await freeSpeakImpl(text, lang);
        voiceDegraded = false;
        return { engine: spoken.engine, audio: spoken.audio, contentType: "audio/mpeg" };
      }
    } catch (error) {
      console.error(`[stagevoice] voice failed: ${error instanceof Error ? error.message : "error"}`);
      if (engines.voiceLabel === "Free Live AI Voice") voiceDegraded = true;
    }
    return { engine: "browser", audio: null, contentType: null };
  }

  async function translateLine(
    text: string,
    sourceLang: LangCode,
    targetLang: LangCode,
    glossary?: readonly string[],
  ) {
    const neural = engines.translationEngine === "openai";
    const free = !neural && (deps.freeProviders !== false || Boolean(deps.translateFree));
    return translateText({
      text,
      sourceLang,
      targetLang,
      glossary,
      mode: neural ? "openai" : free ? "free" : "offline",
      complete: neural ? (deps.complete ?? ((system, user) => openaiComplete(env, system, user))) : undefined,
      freeTranslate: free ? translateFreeImpl : undefined,
    });
  }

  async function speakableSegment(
    text: string,
    sourceLang: LangCode,
    targetLang: LangCode,
    glossary?: readonly string[],
  ): Promise<{ ok: true; segment: WireSegment } | { ok: false; status: number; error: string; message: string }> {
    const translated = await translateLine(text, sourceLang, targetLang, glossary);
    if (!translated.ok) {
      const status = translated.error === "needs-neural" ? 422 : translated.error === "empty" ? 400 : 502;
      return { ok: false, status, error: translated.error, message: translated.message };
    }
    const speech = await synthesize(translated.text, targetLang);
    const segment: WireSegment = {
      id: randomUUID(),
      sourceText: text.replace(/\s+/g, " ").trim(),
      translatedText: translated.text,
      sourceLang,
      targetLang,
      createdAt: Date.now(),
      voiceEngine: speech.engine,
      translationEngine: translated.engine,
      audioUrl: speech.audio ? saveAudio(speech.audio, speech.contentType ?? "audio/mpeg") : null,
    };
    return { ok: true, segment };
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, ...publicEngines() });
  });

  if (mockProviders) {
    app.get("/api/mock-stats", (_req, res) => {
      res.json({ mock: true, ...mockProviders.stats() });
    });
  }

  app.post("/api/rooms", (req, res) => {
    const body = (req.body ?? {}) as {
      sourceLang?: unknown;
      targetLang?: unknown;
      glossary?: unknown;
    };
    const glossary = Array.isArray(body.glossary)
      ? body.glossary.filter((term): term is string => typeof term === "string")
      : undefined;
    const room = store.create({
      sourceLang: isLangCode(body.sourceLang) ? body.sourceLang : "en",
      targetLang: isLangCode(body.targetLang) ? body.targetLang : "hu",
      glossary,
    });
    res.status(201).json({ ...room, ...publicEngines(), joinPath: `/listen/${room.code}` });
  });

  app.get("/api/rooms/:code", (req, res) => {
    const code = normalizeRoomCode(param(req.params.code));
    const room = store.get(code);
    if (!room) {
      res.status(404).json({ error: "not-found", message: "That room code is not active." });
      return;
    }
    res.json({ ...room, ...publicEngines(), joinPath: `/listen/${room.code}` });
  });

  app.put("/api/rooms/:code/glossary", (req, res) => {
    const code = normalizeRoomCode(param(req.params.code));
    const terms = (req.body as { terms?: unknown })?.terms;
    if (!Array.isArray(terms) || terms.some((term) => typeof term !== "string")) {
      res.status(400).json({ error: "bad-glossary", message: "Send glossary terms as a list of strings." });
      return;
    }
    const glossary = store.setGlossary(code, terms);
    if (!glossary) {
      res.status(404).json({ error: "not-found", message: "That room code is not active." });
      return;
    }
    const room = store.get(code);
    if (room) {
      broadcast(code, {
        type: "config",
        sourceLang: room.sourceLang,
        targetLang: room.targetLang,
        glossary,
      });
    }
    res.json({ glossary });
  });

  app.put("/api/rooms/:code/languages", (req, res) => {
    const code = normalizeRoomCode(param(req.params.code));
    const body = (req.body ?? {}) as { sourceLang?: unknown; targetLang?: unknown };
    if (!isLangCode(body.sourceLang) || !isLangCode(body.targetLang)) {
      res.status(400).json({ error: "bad-language", message: "Choose a supported language." });
      return;
    }
    if (body.sourceLang === body.targetLang) {
      res.status(400).json({ error: "bad-language", message: "Choose two different languages." });
      return;
    }
    if (!store.setLanguages(code, body.sourceLang, body.targetLang)) {
      res.status(404).json({ error: "not-found", message: "That room code is not active." });
      return;
    }
    const glossary = store.get(code)?.glossary ?? [];
    broadcast(code, {
      type: "config",
      sourceLang: body.sourceLang,
      targetLang: body.targetLang,
      glossary,
    });
    res.json({ sourceLang: body.sourceLang, targetLang: body.targetLang });
  });

  app.put("/api/rooms/:code/control", (req, res) => {
    const code = normalizeRoomCode(param(req.params.code));
    const paused = Boolean((req.body as { paused?: unknown })?.paused);
    if (!store.setPaused(code, paused)) {
      res.status(404).json({ error: "not-found", message: "That room code is not active." });
      return;
    }
    broadcast(code, { type: "control", paused });
    res.json({ paused });
  });

  app.post("/api/rooms/:code/utterance", (req, res, next) => {
    const contentType = String(req.headers["content-type"] ?? "");
    if (contentType.includes("json")) {
      next();
      return;
    }
    express.raw({ type: "*/*", limit: "12mb" })(req, res, next);
  }, async (req, res) => {
    const code = normalizeRoomCode(param(req.params.code));
    const room = store.get(code);
    if (!room) {
      res.status(404).json({ error: "not-found", message: "That room code is not active." });
      return;
    }
    if (room.paused) {
      res.status(409).json({ error: "paused", message: "Broadcast is paused." });
      return;
    }

    try {
      const segment = await enqueue(code, async () => {
        const current = store.get(code);
        if (!current) {
          return { ok: false as const, status: 404, error: "not-found", message: "That room code is not active." };
        }
        if (current.paused) {
          return { ok: false as const, status: 409, error: "paused", message: "Broadcast is paused." };
        }
        const text = await readUtterance(req, current.sourceLang);
        const produced = await speakableSegment(text, current.sourceLang, current.targetLang, current.glossary);
        if (!produced.ok) return produced;
        store.addSegment(code, produced.segment);
        broadcast(code, {
          type: "segment",
          segment: produced.segment,
          listenerCount: store.listenerCount(code),
        });
        return { ok: true as const, segment: produced.segment };
      });
      if (!segment.ok) {
        res.status(segment.status).json({ error: segment.error, message: segment.message });
        return;
      }
      res.json({ segment: segment.segment });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not broadcast that line.";
      const status = /transcription|neural/i.test(message) ? 409 : 400;
      res.status(status).json({ error: "utterance", message });
    }
  });

  async function renderHeard(
    text: string,
    sourceLang: LangCode,
    targetLang: LangCode,
    glossary: readonly string[] | undefined,
  ): Promise<HeardPayload> {
    const applied = normalizeGlossary(glossary ? [...glossary] : undefined);
    const key = `${sourceLang}|${targetLang}|${applied.join("\u0001")}|${text}`;
    const cached = heardCache.get(key);
    if (cached) return cached;
    const pending = heardInflight.get(key);
    if (pending) return pending;
    const job = (async () => {
      if (sourceLang === targetLang) {
        const speech = await synthesize(text, targetLang);
        return {
          text,
          lang: targetLang,
          audioUrl: speech.audio ? saveAudio(speech.audio, speech.contentType ?? "audio/mpeg") : null,
          voiceEngine: speech.engine,
        };
      }
      const produced = await speakableSegment(text, sourceLang, targetLang, applied);
      if (!produced.ok) {
        throw Object.assign(new Error(produced.message), { status: produced.status, code: produced.error });
      }
      return {
        text: produced.segment.translatedText,
        lang: targetLang,
        audioUrl: produced.segment.audioUrl,
        voiceEngine: produced.segment.voiceEngine,
      };
    })();
    heardInflight.set(key, job);
    try {
      const result = await job;
      if (heardCache.size > 80) {
        const oldest = heardCache.keys().next().value;
        if (oldest) heardCache.delete(oldest);
      }
      heardCache.set(key, result);
      return result;
    } finally {
      heardInflight.delete(key);
    }
  }

  app.post("/api/hear", async (req, res) => {
    const body = (req.body ?? {}) as {
      text?: unknown;
      sourceLang?: unknown;
      targetLang?: unknown;
      glossary?: unknown;
    };
    if (!isLangCode(body.sourceLang) || !isLangCode(body.targetLang)) {
      res.status(400).json({ error: "bad-language", message: "Choose a supported language." });
      return;
    }
    const text = typeof body.text === "string" ? body.text.replace(/\s+/g, " ").trim() : "";
    if (!text) {
      res.status(400).json({ error: "empty", message: "Nothing to translate." });
      return;
    }
    const glossary = Array.isArray(body.glossary)
      ? body.glossary.filter((term): term is string => typeof term === "string")
      : undefined;
    try {
      const heard = await renderHeard(text, body.sourceLang, body.targetLang, glossary);
      res.json(heard);
    } catch (error) {
      const status = typeof (error as { status?: unknown }).status === "number" ? (error as { status: number }).status : 502;
      const code = typeof (error as { code?: unknown }).code === "string" ? (error as { code: string }).code : "failed";
      const message = error instanceof Error ? error.message : "Could not translate that line.";
      res.status(status).json({ error: code, message });
    }
  });

  app.post("/api/interpret", async (req, res) => {
    const body = (req.body ?? {}) as {
      text?: unknown;
      sourceLang?: unknown;
      targetLang?: unknown;
      glossary?: unknown;
    };
    const sourceLang = isLangCode(body.sourceLang) ? body.sourceLang : "en";
    const targetLang = isLangCode(body.targetLang) ? body.targetLang : "hu";
    if (sourceLang === targetLang) {
      res.status(400).json({ error: "bad-language", message: "Choose two different languages." });
      return;
    }
    const glossary = Array.isArray(body.glossary)
      ? body.glossary.filter((term): term is string => typeof term === "string")
      : undefined;
    const text = typeof body.text === "string" ? body.text : "";
    const produced = await speakableSegment(text, sourceLang, targetLang, glossary);
    if (!produced.ok) {
      res.status(produced.status).json({ error: produced.error, message: produced.message });
      return;
    }
    res.json({ segment: produced.segment });
  });

  app.post("/api/tts", async (req, res) => {
    const body = (req.body ?? {}) as { text?: unknown; lang?: unknown };
    const lang = isLangCode(body.lang) ? body.lang : "hu";
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) {
      res.status(400).json({ error: "empty", message: "Nothing to speak." });
      return;
    }
    const speech = await synthesize(text.slice(0, 1200), lang);
    res.json({
      voiceEngine: speech.engine,
      audioUrl: speech.audio ? saveAudio(speech.audio, speech.contentType ?? "audio/mpeg") : null,
    });
  });

  app.get("/api/audio/:id", (req, res) => {
    const item = readAudio(param(req.params.id));
    if (!item) {
      res.status(404).end();
      return;
    }
    const size = item.bytes.length;
    const range = parseByteRange(req.headers.range, size);
    res.setHeader("Content-Type", item.type || "audio/mpeg");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "private, max-age=1800");
    if (range === "invalid") {
      res.status(416);
      res.setHeader("Content-Range", `bytes */${size}`);
      res.end();
      return;
    }
    if (!range) {
      res.setHeader("Content-Length", String(size));
      res.status(200).end(item.bytes);
      return;
    }
    const slice = item.bytes.subarray(range.start, range.end + 1);
    res.status(206);
    res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
    res.setHeader("Content-Length", String(slice.length));
    res.end(slice);
  });

  async function readUtterance(req: Request, lang: LangCode): Promise<string> {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length < 200) throw new Error("That audio clip was too short.");
      if (engines.translationEngine !== "openai") {
        throw new Error(
          "Neural transcription needs OPENAI_API_KEY. Browser Fallback uses the speech recognizer instead.",
        );
      }
      const mime = String(req.headers["content-type"] ?? "audio/webm").split(";")[0].trim();
      const transcript = deps.transcribe
        ? await deps.transcribe(req.body, mime, lang)
        : await openaiTranscribe(env, req.body, mime, lang);
      if (!transcript.trim()) throw new Error("No speech was heard in that clip.");
      return transcript;
    }
    const text = (req.body as { text?: unknown })?.text;
    if (typeof text !== "string" || !text.trim()) throw new Error("Nothing to broadcast.");
    return text;
  }

  wss.on("connection", (socket, request) => {
    const url = new URL(request.url ?? "/ws", "http://127.0.0.1");
    const code = normalizeRoomCode(url.searchParams.get("room") ?? "");
    const role = url.searchParams.get("role") === "host" ? "host" : "listener";
    if (!store.get(code)) {
      socket.close(1008, "room");
      return;
    }
    const client: Client = { socket, code, role, id: randomUUID() };
    clients.add(client);
    if (role === "listener") store.addListener(code, client.id);
    const state = snapshot(code);
    if (state) send(socket, state);
    broadcast(code, { type: "listeners", listenerCount: store.listenerCount(code) });
    socket.on("close", () => {
      clients.delete(client);
      if (role === "listener") store.removeListener(code, client.id);
      broadcast(code, { type: "listeners", listenerCount: store.listenerCount(code) });
    });
    socket.on("error", () => {
      socket.close();
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (client.socket.readyState === client.socket.OPEN) client.socket.ping();
    }
  }, 25000);
  heartbeat.unref?.();

  const dist = path.resolve(deps.staticRoot ?? "dist");
  const indexHtml = path.join(dist, "index.html");
  if (existsSync(indexHtml)) {
    app.use(
      express.static(dist, {
        index: false,
        setHeaders(res, filePath) {
          applyStaticHeaders(res, filePath);
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") {
        next();
        return;
      }
      if (req.path.startsWith("/api") || req.path.startsWith("/ws") || req.path.includes(".")) {
        next();
        return;
      }
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(indexHtml);
    });
  }

  async function close(): Promise<void> {
    clearInterval(heartbeat);
    for (const client of wss.clients) client.terminate();
    wss.close();
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }

  return { app, server, wss, store, engines, close };
}

export function listen(server: Server, port = Number(process.env.PORT || 8787)): Promise<void> {
  return new Promise((resolve) => {
    server.listen(port, "0.0.0.0", () => resolve());
  });
}
