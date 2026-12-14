/**
 * Capacity test for one Vital Voice room.
 *
 * Each simulated listener does what the headphone page does: open the room,
 * join /ws as a listener, send { type: "hear", lang }, and on every spoken line
 * either use the broadcast clip (room language, female voice) or POST /api/hear,
 * then fetch the audio. Listeners are spread round-robin across every language.
 * The host creates the room with a host secret and sends that secret on each line.
 *
 * Local runs start the server with VITAL_VOICE_MOCK=1 so Google Translate and
 * Edge TTS are not contacted. The free-tier shape (0.1 CPU, 512 MB RSS) is
 * applied to that process: CPU by pausing it, memory by stopping the run if
 * RSS crosses 512 MB. This environment cannot create a cgroup.
 *
 *   npm run loadtest
 *   npm run loadtest -- --steps 10,25 --lines 2
 *   npm run loadtest:live
 */
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { URL } from "node:url";
import { WebSocket } from "ws";
import { LANGS, type LangCode } from "../shared/languages";
import { planListenerLine } from "../shared/listener";
import type { ServerMessage, WireSegment } from "../shared/wire";

const CODES: LangCode[] = LANGS.map((lang) => lang.code);
const LIVE_ORIGIN = "https://vital-voice.onrender.com";
const LIVE_MAX_LISTENERS = 50;
const LIVE_MAX_LINES = 5;
const RSS_LIMIT_KB = 512 * 1024;
const ERROR_BREAK = 0.05;
const CONNECT_BREAK = 0.05;
const DELIVERY_P95_BREAK_MS = 15_000;
const AUDIO_P95_BREAK_MS = 10_000;
const PLAYABLE_P95_BREAK_MS = 12_000;

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 4096, maxFreeSockets: 256 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 4096, maxFreeSockets: 256 });

interface MockStats {
  mock: true;
  translateCalls: number;
  ttsCalls: number;
  translateMs: number;
  ttsMs: number;
  audioBytes: number;
}

interface Health {
  ok: boolean;
  voiceLabel?: string;
  voiceEngine?: string;
  translationEngine?: string;
}

interface LineSample {
  translate: number | null;
  tts: number | null;
  uniqueAudioUrls: number;
  deliveryP50: number | null;
  playableP50: number | null;
  errors: number;
  utteranceOk: boolean;
}

interface StepResult {
  listenersRequested: number;
  listenersConnected: number;
  connectFailures: number;
  lines: number;
  deliveryMs: Percentile;
  playableMs: Percentile;
  audioMs: Percentile;
  byLanguage: Record<string, { listeners: number; playableP50: number | null; audioP50: number | null }>;
  errors: number;
  errorRate: number;
  disconnects: number;
  disconnectRate: number;
  rssMb: { start: number | null; peak: number | null; end: number | null };
  cpuPercentOfOneCore: { avgBusy: number | null; peak: number | null };
  cpuThrottleMs: number | null;
  externalPerLine: { translate: number | null; tts: number | null };
  observedClipsPerLine: number | null;
  perLine: LineSample[];
  broke: boolean;
  breakReason: string | null;
}

interface Percentile {
  p50: number | null;
  p95: number | null;
  n: number;
}

interface Buckets {
  delivery: number[];
  playable: number[];
  audio: number[];
  errors: number;
  urls: Set<string>;
  byLanguage: Map<LangCode, { playable: number[]; audio: number[] }>;
}

class SimListener {
  readonly lang: LangCode;
  ws: WebSocket | null = null;
  glossary: string[] = [];
  sourceLang: LangCode = "en";
  targetLang: LangCode = "hu";
  readonly state: Promise<void>;
  expectedClose = false;
  unexpectedClose = false;
  private resolveState: (() => void) | null = null;
  private generation = 0;
  private handler: ((segment: WireSegment, receivedAt: number) => void) | null = null;
  private queue: Array<{ segment: WireSegment; receivedAt: number }> = [];

  constructor(lang: LangCode) {
    this.lang = lang;
    this.state = new Promise((resolve) => {
      this.resolveState = resolve;
    });
  }

  attach(ws: WebSocket): void {
    this.ws = ws;
    ws.on("message", (data) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(data.toString()) as ServerMessage;
      } catch {
        return;
      }
      if (message.type === "state") {
        this.glossary = message.glossary;
        this.sourceLang = message.sourceLang;
        this.targetLang = message.targetLang;
        this.resolveState?.();
        this.resolveState = null;
        return;
      }
      if (message.type === "segment") {
        const receivedAt = Date.now();
        const handler = this.handler;
        if (handler) {
          this.handler = null;
          handler(message.segment, receivedAt);
        } else {
          this.queue.push({ segment: message.segment, receivedAt });
        }
      }
    });
    ws.on("close", () => {
      if (!this.expectedClose) this.unexpectedClose = true;
    });
    ws.on("error", () => {
      /* close follows */
    });
  }

  beginLine(onSegment: (segment: WireSegment, receivedAt: number) => void): void {
    this.generation += 1;
    const generation = this.generation;
    const queued = this.queue.shift();
    this.queue.length = 0;
    if (queued) {
      onSegment(queued.segment, queued.receivedAt);
      return;
    }
    this.handler = (segment, receivedAt) => {
      if (this.generation !== generation) return;
      onSegment(segment, receivedAt);
    };
  }

  endLine(): void {
    this.generation += 1;
    this.handler = null;
  }

  close(): void {
    this.expectedClose = true;
    const socket = this.ws;
    if (!socket) return;
    try {
      socket.close();
    } catch {
      /* already closing */
    }
    setTimeout(() => {
      if (socket.readyState !== socket.CLOSED) socket.terminate();
    }, 500).unref?.();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function flag(name: string): boolean {
  return process.argv.includes(name);
}

function optionalArg(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) return null;
  return value;
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[rank] ?? null;
}

function summarize(values: number[]): Percentile {
  return { p50: percentile(values, 50), p95: percentile(values, 95), n: values.length };
}

function round(value: number | null, digits = 0): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function cpuSeconds(pid: number): number {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  const end = stat.lastIndexOf(")");
  const fields = stat.slice(end + 2).trim().split(/\s+/);
  const utime = Number(fields[11]);
  const stime = Number(fields[12]);
  return (utime + stime) / 100;
}

function rssKb(pid: number): number {
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
  if (!match?.[1]) throw new Error(`no VmRSS for ${pid}`);
  return Number(match[1]);
}

function startCpuQuota(pid: number, fraction: number) {
  let stopped = false;
  let stops = 0;
  let stoppedMs = 0;
  let lastCpu = cpuSeconds(pid);
  let lastWall = process.hrtime.bigint();
  const timer = setInterval(() => {
    if (stopped) return;
    let usedCpu = 0;
    try {
      const cpu = cpuSeconds(pid);
      const now = process.hrtime.bigint();
      const wall = Number(now - lastWall) / 1e9;
      usedCpu = Math.max(0, cpu - lastCpu);
      lastCpu = cpu;
      lastWall = now;
      const over = usedCpu - wall * fraction;
      if (over <= 0.005) return;
      const pauseMs = Math.min(400, Math.max(20, (over / fraction) * 1000));
      process.kill(pid, "SIGSTOP");
      stopped = true;
      stops += 1;
      stoppedMs += pauseMs;
      setTimeout(() => {
        try {
          process.kill(pid, "SIGCONT");
        } catch {
          /* exited */
        }
        try {
          lastCpu = cpuSeconds(pid);
        } catch {
          /* exited */
        }
        lastWall = process.hrtime.bigint();
        stopped = false;
      }, pauseMs).unref?.();
    } catch {
      /* process is gone */
    }
  }, 50);
  timer.unref?.();
  return {
    stats: () => ({ stops, stoppedMs }),
    stop() {
      clearInterval(timer);
      try {
        process.kill(pid, "SIGCONT");
      } catch {
        /* already gone */
      }
    },
  };
}

function startSampler(pid: number, onRss: (kb: number) => void) {
  let peak = 0;
  try {
    peak = rssKb(pid);
  } catch {
    peak = 0;
  }
  let lastCpu = 0;
  try {
    lastCpu = cpuSeconds(pid);
  } catch {
    lastCpu = 0;
  }
  let lastWall = Date.now();
  const samples: Array<{ cpu: number; busy: boolean }> = [];
  let busy = false;
  const timer = setInterval(() => {
    try {
      const rss = rssKb(pid);
      peak = Math.max(peak, rss);
      onRss(rss);
      const cpu = cpuSeconds(pid);
      const now = Date.now();
      const dt = (now - lastWall) / 1000;
      if (dt > 0) samples.push({ cpu: ((cpu - lastCpu) / dt) * 100, busy });
      lastCpu = cpu;
      lastWall = now;
    } catch {
      /* process is gone */
    }
  }, 200);
  timer.unref?.();
  const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  return {
    setBusy(value: boolean) {
      busy = value;
    },
    peakKb: () => peak,
    resetPeak() {
      try {
        peak = rssKb(pid);
      } catch {
        peak = 0;
      }
    },
    stop() {
      clearInterval(timer);
      const all = samples.map((sample) => sample.cpu);
      const active = samples.filter((sample) => sample.busy).map((sample) => sample.cpu);
      return {
        peakRssKb: peak,
        avgCpuBusy: average(active),
        peakCpu: all.length ? Math.max(...all) : null,
      };
    },
  };
}

function request(
  urlStr: string,
  method: string,
  body?: string,
  timeoutMs = 20_000,
  extraHeaders?: Record<string, string>,
): Promise<{ status: number; body: Buffer }> {
  const url = new URL(urlStr);
  const lib = url.protocol === "https:" ? https : http;
  const agent = url.protocol === "https:" ? httpsAgent : httpAgent;
  const payload = body ? Buffer.from(body) : null;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method,
        agent,
        timeout: timeoutMs,
        headers: {
          "user-agent": "VitalVoiceLoadTest",
          accept: "application/json, audio/mpeg, */*",
          ...(extraHeaders ?? {}),
          ...(payload
            ? { "content-type": "application/json", "content-length": String(payload.length) }
            : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let received = 0;
        res.on("data", (chunk: Buffer) => {
          received += chunk.length;
          if (received > 2_000_000) {
            req.destroy(new Error("response too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("timeout"));
    });
    req.end(payload ?? undefined);
  });
}

async function postJson(
  url: string,
  payload: unknown,
  timeoutMs = 20_000,
  extraHeaders?: Record<string, string>,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const response = await request(url, "POST", JSON.stringify(payload), timeoutMs, extraHeaders);
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(response.body.toString() || "{}") as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { status: response.status, json };
}

function wsUrl(base: string, code: string, role: "host" | "listener"): string {
  const url = new URL(base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws";
  url.search = "";
  url.searchParams.set("room", code);
  url.searchParams.set("role", role);
  return url.toString();
}

async function connectOne(base: string, code: string, lang: LangCode, openTimeoutMs: number): Promise<SimListener> {
  const room = await request(`${base}/api/rooms/${code}`, "GET", undefined, openTimeoutMs);
  if (room.status !== 200) throw new Error(`room ${room.status}`);
  const listener = new SimListener(lang);
  const ws = new WebSocket(wsUrl(base, code, "listener"));
  listener.attach(ws);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("open timeout")), openTimeoutMs);
      ws.once("open", () => {
        clearTimeout(timer);
        resolve();
      });
      ws.once("error", (error) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("socket error"));
      });
    });
    ws.send(JSON.stringify({ type: "hear", lang }));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("no state")), openTimeoutMs);
      listener.state.then(
        () => {
          clearTimeout(timer);
          resolve();
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  } catch (error) {
    listener.close();
    throw error;
  }
  return listener;
}

async function connectHost(base: string, code: string): Promise<WebSocket> {
  const ws = new WebSocket(wsUrl(base, code, "host"));
  ws.on("message", () => undefined);
  ws.on("error", () => undefined);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("host open timeout")), 10_000);
    ws.once("open", () => {
      clearTimeout(timer);
      resolve();
    });
    ws.once("error", (error) => {
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error("host socket"));
    });
  });
  return ws;
}

async function connectListeners(base: string, code: string, count: number, openTimeoutMs: number): Promise<{ listeners: SimListener[]; failures: number }> {
  const listeners: SimListener[] = [];
  let failures = 0;
  const batchSize = 25;
  for (let start = 0; start < count; start += batchSize) {
    const size = Math.min(batchSize, count - start);
    const jobs = Array.from({ length: size }, (_, offset) =>
      connectOne(base, code, CODES[(start + offset) % CODES.length] ?? "hu", openTimeoutMs),
    );
    const results = await Promise.allSettled(jobs);
    for (const result of results) {
      if (result.status === "fulfilled") listeners.push(result.value);
      else failures += 1;
    }
  }
  return { listeners, failures };
}

function lineText(listeners: number, index: number): string {
  return `LOAD TEST ignore this line ${listeners}-${index}. Vital Health welcomes the room to this capacity check.`;
}

async function readMockStats(base: string): Promise<MockStats | null> {
  try {
    const response = await request(`${base}/api/mock-stats`, "GET", undefined, 5_000);
    if (response.status !== 200) return null;
    return JSON.parse(response.body.toString()) as MockStats;
  } catch {
    return null;
  }
}

async function playLine(
  base: string,
  listener: SimListener,
  segment: WireSegment,
  t0: number,
  receivedAt: number,
  buckets: Buckets,
  timeoutMs: number,
): Promise<void> {
  const plan = planListenerLine(segment, listener.lang, "female");
  let audioUrl: string | null;
  if (plan.action === "use") {
    audioUrl = plan.audioUrl;
    buckets.playable.push(receivedAt - t0);
    pushLang(buckets, listener.lang, receivedAt - t0);
  } else {
    const heard = await postJson(
      `${base}/api/hear`,
      {
        text: plan.text,
        sourceLang: plan.sourceLang,
        targetLang: plan.targetLang,
        glossary: listener.glossary,
        voice: "female",
      },
      timeoutMs,
    );
    if (heard.status !== 200) throw new Error(`hear ${heard.status}`);
    const playableAt = Date.now() - t0;
    buckets.playable.push(playableAt);
    audioUrl = typeof heard.json.audioUrl === "string" ? heard.json.audioUrl : null;
    pushLang(buckets, listener.lang, playableAt);
  }
  if (!audioUrl) throw new Error("no audio");
  const started = Date.now();
  const audio = await request(`${base}${audioUrl}`, "GET", undefined, timeoutMs);
  if (audio.status !== 200 || audio.body.length < 64) throw new Error(`audio ${audio.status}`);
  const audioMs = Date.now() - started;
  buckets.audio.push(audioMs);
  buckets.urls.add(audioUrl);
  const langBucket = buckets.byLanguage.get(listener.lang);
  if (langBucket) langBucket.audio.push(audioMs);
}

function pushLang(buckets: Buckets, lang: LangCode, playableMs: number): void {
  let bucket = buckets.byLanguage.get(lang);
  if (!bucket) {
    bucket = { playable: [], audio: [] };
    buckets.byLanguage.set(lang, bucket);
  }
  bucket.playable.push(playableMs);
}

function trackListener(
  base: string,
  listener: SimListener,
  t0: number,
  buckets: Buckets,
  timeoutMs: number,
): { promise: Promise<void>; cancel: () => void } {
  let settled = false;
  let cancel = () => {};
  const promise = new Promise<void>((resolve) => {
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(() => {
      buckets.errors += 1;
      finish();
    }, timeoutMs);
    cancel = () => {
      clearTimeout(timer);
      if (!settled) buckets.errors += 1;
      finish();
    };
    listener.beginLine((segment, receivedAt) => {
      clearTimeout(timer);
      buckets.delivery.push(receivedAt - t0);
      void playLine(base, listener, segment, t0, receivedAt, buckets, timeoutMs)
        .catch(() => {
          buckets.errors += 1;
        })
        .finally(finish);
    });
  });
  return { promise, cancel };
}

async function runLine(
  base: string,
  code: string,
  hostSecret: string,
  listeners: SimListener[],
  text: string,
  timeoutMs: number,
  live: boolean,
): Promise<{ buckets: Buckets; utteranceOk: boolean; utteranceError: string; translate: number | null; tts: number | null }> {
  if (live) linesBudget.check();
  const before = await readMockStats(base);
  const buckets: Buckets = {
    delivery: [],
    playable: [],
    audio: [],
    errors: 0,
    urls: new Set(),
    byLanguage: new Map(),
  };
  const open = listeners.filter((listener) => listener.ws?.readyState === WebSocket.OPEN);
  for (const listener of listeners) {
    if (listener.ws?.readyState !== WebSocket.OPEN) buckets.errors += 1;
  }
  const t0 = Date.now();
  const tracked = open.map((listener) => trackListener(base, listener, t0, buckets, timeoutMs));
  let utteranceOk = false;
  let utteranceError = "";
  try {
    const uttered = await postJson(`${base}/api/rooms/${code}/utterance`, { text }, timeoutMs, {
      "x-host-secret": hostSecret,
    });
    utteranceOk = uttered.status === 200;
    if (!utteranceOk) utteranceError = `${uttered.status} ${JSON.stringify(uttered.json).slice(0, 180)}`;
  } catch (error) {
    utteranceError = error instanceof Error ? error.message : "utterance failed";
  }
  if (!utteranceOk) {
    for (const item of tracked) item.cancel();
  }
  await Promise.all(tracked.map((item) => item.promise));
  for (const listener of listeners) listener.endLine();
  const after = await readMockStats(base);
  const translate = before && after ? after.translateCalls - before.translateCalls : null;
  const tts = before && after ? after.ttsCalls - before.ttsCalls : null;
  if (live) linesBudget.commit();
  return { buckets, utteranceOk, utteranceError, translate, tts };
}

const linesBudget = {
  sent: 0,
  check() {
    if (this.sent >= LIVE_MAX_LINES) throw new Error(`refusing to send more than ${LIVE_MAX_LINES} live lines`);
  },
  commit() {
    this.sent += 1;
  },
};


let serverGone = false;
let memoryTripped = false;


function safeRssMb(pid: number): number | null {
  try {
    return round(rssKb(pid) / 1024, 1);
  } catch {
    return null;
  }
}

function estimatedTranslate(lines: LineSample[]): number | null {
  if (lines.length === 0) return null;
  // The source-language clip is voice only. Every other clip is one translation.
  const clips = lines.reduce((sum, line) => sum + line.uniqueAudioUrls, 0) / lines.length;
  if (clips <= 0) return null;
  return round(Math.max(0, clips - 1), 2);
}

function estimatedTts(lines: LineSample[]): number | null {
  if (lines.length === 0) return null;
  const clips = lines.reduce((sum, line) => sum + line.uniqueAudioUrls, 0) / lines.length;
  return round(clips, 2);
}

function fmt(value: number | null, digits = 0): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  return digits === 0 ? String(Math.round(value)) : value.toFixed(digits);
}

function printReport(results: StepResult[], health: Health, notes: string[]): void {
  console.log("");
  console.log(`Engine: ${health.voiceLabel ?? "unknown"} / voice ${health.voiceEngine ?? "unknown"} / translation ${health.translationEngine ?? "unknown"}`);
  for (const note of notes) console.log(note);
  console.log("");
  console.log("| N | connected | delivery p50 | delivery p95 | playable p50 | playable p95 | audio p50 | audio p95 | error % | disconnect % | RSS peak MB | CPU busy % | throttle s | translate/line | tts/line | result |");
  console.log("|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|");
  for (const step of results) {
    const result = step.breakReason ?? "ok";
    console.log(
      `| ${step.listenersRequested} | ${step.listenersConnected} | ${fmt(step.deliveryMs.p50)} | ${fmt(step.deliveryMs.p95)} | ${fmt(step.playableMs.p50)} | ${fmt(step.playableMs.p95)} | ${fmt(step.audioMs.p50)} | ${fmt(step.audioMs.p95)} | ${fmt((step.errorRate ?? 0) * 100, 2)} | ${fmt(step.disconnectRate * 100, 2)} | ${fmt(step.rssMb.peak, 1)} | ${fmt(step.cpuPercentOfOneCore.avgBusy, 1)} | ${fmt(step.cpuThrottleMs === null ? null : step.cpuThrottleMs / 1000, 1)} | ${fmt(step.externalPerLine.translate, 2)} | ${fmt(step.externalPerLine.tts, 2)} | ${result} |`,
    );
  }
  console.log("");
  for (const step of results) {
    const langs = Object.entries(step.byLanguage)
      .filter(([, value]) => value.listeners > 0)
      .map(([lang, value]) => `${lang} n=${value.listeners} playableP50=${fmt(value.playableP50)} audioP50=${fmt(value.audioP50)}`)
      .join("; ");
    console.log(`N=${step.listenersRequested} languages: ${langs}`);
    for (const [index, line] of step.perLine.entries()) {
      console.log(
        `  line ${index + 1}: translate=${line.translate ?? "est"} tts=${line.tts ?? "est"} clips=${line.uniqueAudioUrls} deliveryP50=${fmt(line.deliveryP50)} playableP50=${fmt(line.playableP50)} errors=${line.errors} utterance=${line.utteranceOk}`,
      );
    }
  }
}

async function freePort(start: number): Promise<number> {
  for (let port = start; port < start + 20; port += 1) {
    const open = await new Promise<boolean>((resolve) => {
      const server = net.createServer();
      server.once("error", () => resolve(false));
      server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
    });
    if (open) return port;
  }
  throw new Error("no free port");
}

async function waitForOk(url: string, timeoutMs: number): Promise<{ status: number; body: string }> {
  const deadline = Date.now() + timeoutMs;
  let last = "no response";
  while (Date.now() < deadline) {
    try {
      const response = await request(url, "GET", undefined, Math.min(20_000, timeoutMs));
      if (response.status === 200) return { status: response.status, body: response.body.toString() };
      last = `status ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : "error";
    }
    await sleep(url.startsWith("https") ? 5_000 : 250);
  }
  throw new Error(`timed out waiting for ${url}: ${last}`);
}

function spawnServer(port: number): { child: ChildProcess; stop: () => Promise<void> } {
  const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      VITAL_VOICE_MOCK: "1",
      VITAL_VOICE_MOCK_TRANSLATE_MS: process.env.VITAL_VOICE_MOCK_TRANSLATE_MS ?? "300",
      VITAL_VOICE_MOCK_TTS_MS: process.env.VITAL_VOICE_MOCK_TTS_MS ?? "700",
      VITAL_VOICE_MOCK_AUDIO_BYTES: process.env.VITAL_VOICE_MOCK_AUDIO_BYTES ?? "32768",
      OPENAI_API_KEY: "",
      ELEVENLABS_API_KEY: "",
      VOICE_PROVIDER: "auto",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const chunks: Buffer[] = [];
  let stopping = false;
  const keep = (chunk: Buffer) => {
    chunks.push(chunk);
    if (chunks.reduce((sum, item) => sum + item.length, 0) > 200_000) chunks.shift();
    process.stderr.write(chunk);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  child.on("exit", (code, signal) => {
    if (stopping) return;
    serverGone = true;
    console.error(`server exited (${signal ?? code ?? "signal"})`);
  });
  return {
    child,
    async stop() {
      stopping = true;
      if (child.exitCode !== null || child.signalCode !== null) return;
      try {
        if (child.pid) process.kill(child.pid, "SIGCONT");
      } catch {
        /* not stopped */
      }
      child.kill("SIGTERM");
      const exited = await Promise.race([
        new Promise<boolean>((resolve) => child.once("exit", () => resolve(true))),
        sleep(3_000).then(() => false),
      ]);
      if (!exited) child.kill("SIGKILL");
    },
  };
}

function pinToOneCpu(pid: number): void {
  const pin = spawn("taskset", ["-cp", "0", String(pid)], { stdio: "ignore" });
  pin.on("error", () => undefined);
}

async function main(): Promise<void> {
  const live = flag("--live");
  if (live && flag("--steps") && (optionalArg("--steps") ?? "").split(",").some((value) => Number(value) > LIVE_MAX_LISTENERS)) {
    console.log(`Live mode refuses more than ${LIVE_MAX_LISTENERS} listeners. Clamping.`);
  }
  let steps = (optionalArg("--steps") ?? (live ? "10,25,50" : "10,25,50,100,200,400,800"))
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
  if (steps.length === 0) throw new Error("no steps");
  if (live) steps = [...new Set(steps.map((value) => Math.min(LIVE_MAX_LISTENERS, value)))];
  const requestedLines = optionalArg("--lines");
  const lines = live ? 0 : Math.max(1, Number(requestedLines ?? "4") || 4);
  const intervalMs = Math.max(0, Number(optionalArg("--interval") ?? (live ? "5000" : "4000")) || 4000);
  const liveBudget = live
    ? Math.min(LIVE_MAX_LINES, requestedLines ? Math.max(1, Math.floor(Number(requestedLines) || 1)) : LIVE_MAX_LINES)
    : 0;
  const livePlan = live ? distributeLines(steps.length, liveBudget) : [];
  if (live) {
    const plan = steps.map((count, index) => `${count} listeners, ${livePlan[index] ?? 0} lines`).join("; ");
    console.log(`Live plan: ${plan}. Hard cap ${LIVE_MAX_LISTENERS} listeners and ${LIVE_MAX_LINES} lines.`);
  }
  const baseArg = optionalArg("--base");
  if (!live && baseArg && !isLocal(baseArg)) {
    throw new Error("Refusing to ramp a remote host. Use --live for the capped production check.");
  }

  let base = baseArg ?? (live ? LIVE_ORIGIN : "");
  let spawned: ReturnType<typeof spawnServer> | null = null;
  let limiter: ReturnType<typeof startCpuQuota> | null = null;
  let sampler: ReturnType<typeof startSampler> | null = null;
  let pid: number | null = null;
  const notes: string[] = [];
  const results: StepResult[] = [];

  const shutdown = async () => {
    limiter?.stop();
    sampler?.stop();
    await spawned?.stop();
  };
  process.once("SIGINT", () => {
    void shutdown().finally(() => process.exit(130));
  });
  process.once("SIGTERM", () => {
    void shutdown().finally(() => process.exit(143));
  });

  try {
    if (!live && !baseArg) {
      const port = await freePort(Number(optionalArg("--port") ?? "8799") || 8799);
      base = `http://127.0.0.1:${port}`;
      spawned = spawnServer(port);
      pid = spawned.child.pid ?? null;
      if (!pid) throw new Error("server pid missing");
      if (!flag("--no-limit")) {
        pinToOneCpu(pid);
        limiter = startCpuQuota(pid, 0.1);
        notes.push("Local server CPU quota 10% of one core (SIGSTOP), pinned to CPU 0. RSS above 512 MB stops the run.");
      } else {
        notes.push("CPU quota disabled by --no-limit.");
      }
      sampler = startSampler(pid, (kb) => {
        if (kb > RSS_LIMIT_KB && !memoryTripped) {
          memoryTripped = true;
          console.error(`RSS ${Math.round(kb / 1024)} MB crossed the 512 MB free-tier line`);
          try {
            process.kill(pid as number, "SIGCONT");
          } catch {
            /* already running */
          }
          try {
            process.kill(pid as number, "SIGTERM");
          } catch {
            /* already gone */
          }
        }
      });
      notes.push(
        `Mock providers: translate ${process.env.VITAL_VOICE_MOCK_TRANSLATE_MS ?? "300"} ms, voice ${process.env.VITAL_VOICE_MOCK_TTS_MS ?? "700"} ms, audio ${process.env.VITAL_VOICE_MOCK_AUDIO_BYTES ?? "32768"} bytes. No Google or Edge calls.`,
      );
    }

    if (live) {
      console.log(`Waking ${base}`);
      notes.push(`Live check against ${base}. Hard cap ${LIVE_MAX_LISTENERS} listeners and ${LIVE_MAX_LINES} spoken lines.`);
    }
    const healthResponse = await waitForOk(`${base}/api/health`, live ? 180_000 : 30_000);
    const health = JSON.parse(healthResponse.body) as Health;
    if (!live && !baseArg) {
      const stats = await readMockStats(base);
      if (!stats?.mock) throw new Error("local server is not in mock mode; refusing to call real providers");
      notes.push(`Mock delay configured at translate ${stats.translateMs} ms, voice ${stats.ttsMs} ms.`);
    }
    console.log(`Health: ${health.voiceLabel ?? "unknown"} (${health.translationEngine ?? "?"}/${health.voiceEngine ?? "?"})`);

    for (let stepIndex = 0; stepIndex < steps.length; stepIndex += 1) {
      const requested = steps[stepIndex] ?? 0;
      if (live && requested > LIVE_MAX_LISTENERS) throw new Error("live listener cap exceeded");
      if (live && linesBudget.sent >= LIVE_MAX_LINES) {
        notes.push("Stopped before the next step because the 5-line live budget was spent.");
        break;
      }
      const lineCount = live ? (livePlan[stepIndex] ?? 0) : lines;
      if (lineCount < 1) continue;
      if (serverGone || memoryTripped) {
        notes.push("Stopped because the server exited.");
        break;
      }
      console.log(`\nStep N=${requested} lines=${lineCount}`);
      const throttleMark = limiter?.stats().stoppedMs ?? 0;
      const step = await runStepMeasured(base, requested, lineCount, intervalMs, live ? 30_000 : 20_000, live, pid, sampler);
      const throttleMs = limiter ? limiter.stats().stoppedMs - throttleMark : null;
      step.cpuThrottleMs = throttleMs;
      results.push(step);
      console.log(
        `N=${requested} connected=${step.listenersConnected} delivery p50/p95=${fmt(step.deliveryMs.p50)}/${fmt(step.deliveryMs.p95)} ms playable p50/p95=${fmt(step.playableMs.p50)}/${fmt(step.playableMs.p95)} ms audio p50/p95=${fmt(step.audioMs.p50)}/${fmt(step.audioMs.p95)} ms errors=${(step.errorRate * 100).toFixed(2)}% rss=${fmt(step.rssMb.peak, 1)} MB translate/line=${fmt(step.externalPerLine.translate, 2)} tts/line=${fmt(step.externalPerLine.tts, 2)} ${step.breakReason ?? "ok"}`,
      );
      if (step.broke || step.breakReason) {
        notes.push(`Stopped at N=${requested}: ${step.breakReason ?? "server exited"}`);
        break;
      }
    }
    printReport(results, health, notes);
    const payload = JSON.stringify({ health, notes, results }, null, 2);
    writeFileSync("/tmp/vital-voice-loadtest.json", payload);
    console.log(payload);
  } finally {
    await shutdown();
    httpAgent.destroy();
    httpsAgent.destroy();
  }
}

async function runStepMeasured(
  base: string,
  listenersRequested: number,
  lineCount: number,
  intervalMs: number,
  timeoutMs: number,
  live: boolean,
  pid: number | null,
  sampler: ReturnType<typeof startSampler> | null,
): Promise<StepResult> {
  sampler?.resetPeak();
  const rssStart = pid ? safeRssMb(pid) : null;
  const hostSecret = randomUUID();
  const created = await postJson(
    `${base}/api/rooms`,
    { sourceLang: "en", targetLang: "hu", hostSecret },
    20_000,
    { "x-host-secret": hostSecret },
  );
  if (created.status !== 201 || typeof created.json.code !== "string") {
    throw new Error(`could not create room (${created.status})`);
  }
  const code = created.json.code;
  console.log(`Room ${code}`);
  sampler?.setBusy(true);
  const { listeners, failures } = await connectListeners(base, code, listenersRequested, live ? 20_000 : 15_000);
  console.log(`Connected ${listeners.length}/${listenersRequested} (failures ${failures})`);
  let host: WebSocket | null = null;
  try {
    host = await connectHost(base, code);
  } catch (error) {
    console.log(`Host socket failed: ${error instanceof Error ? error.message : "error"}`);
  }

  const perLine: LineSample[] = [];
  const delivery: number[] = [];
  const playable: number[] = [];
  const audio: number[] = [];
  const byLanguage = new Map<LangCode, { playable: number[]; audio: number[] }>();
  let errors = 0;
  let breakReason: string | null = null;
  const counts = new Map<LangCode, number>();
  for (const listener of listeners) counts.set(listener.lang, (counts.get(listener.lang) ?? 0) + 1);
  const busyCpu: number[] = [];

  for (let index = 0; index < lineCount; index += 1) {
    if (live && linesBudget.sent >= LIVE_MAX_LINES) break;
    if (serverGone) {
      breakReason = "server exited";
      break;
    }
    const cpuBefore = pid ? safeCpu(pid) : null;
    const wallBefore = Date.now();
    sampler?.setBusy(true);
    const result = await runLine(base, code, hostSecret, listeners, lineText(listenersRequested, index + 1), timeoutMs, live);
    const wallAfter = Date.now();
    if (pid && cpuBefore !== null) {
      const cpuAfter = safeCpu(pid);
      const dt = (wallAfter - wallBefore) / 1000;
      if (cpuAfter !== null && dt > 0) busyCpu.push(((cpuAfter - cpuBefore) / dt) * 100);
    }
    delivery.push(...result.buckets.delivery);
    playable.push(...result.buckets.playable);
    audio.push(...result.buckets.audio);
    errors += result.buckets.errors;
    for (const [lang, bucket] of result.buckets.byLanguage) {
      const total = byLanguage.get(lang) ?? { playable: [], audio: [] };
      total.playable.push(...bucket.playable);
      total.audio.push(...bucket.audio);
      byLanguage.set(lang, total);
    }
    perLine.push({
      translate: result.translate,
      tts: result.tts,
      uniqueAudioUrls: result.buckets.urls.size,
      deliveryP50: percentile(result.buckets.delivery, 50),
      playableP50: percentile(result.buckets.playable, 50),
      errors: result.buckets.errors,
      utteranceOk: result.utteranceOk,
    });
    console.log(
      `  line ${index + 1}: utterance=${result.utteranceOk} translate=${result.translate ?? "n/a"} tts=${result.tts ?? "n/a"} clips=${result.buckets.urls.size} deliveryP50=${fmt(percentile(result.buckets.delivery, 50))} playableP50=${fmt(percentile(result.buckets.playable, 50))} audioP50=${fmt(percentile(result.buckets.audio, 50))} errors=${result.buckets.errors}`,
    );
    if (!result.utteranceOk) {
      breakReason = `utterance failed: ${result.utteranceError}`;
      break;
    }
    if (live && result.buckets.errors > Math.max(2, listeners.length * 0.2)) {
      breakReason = "live error rate was high; stopped to avoid provider rate limits";
      break;
    }
    sampler?.setBusy(false);
    const spent = wallAfter - wallBefore;
    if (index < lineCount - 1) await sleep(Math.max(0, intervalMs - spent));
  }

  const lineCountDone = perLine.length;
  const attempts = Math.max(1, listeners.length * Math.max(1, lineCountDone));
  const disconnects = listeners.filter((listener) => listener.unexpectedClose).length;
  const errorRate = listeners.length === 0 ? 1 : errors / attempts;
  const disconnectRate = listeners.length ? disconnects / listeners.length : 1;
  const connectRate = listenersRequested ? failures / listenersRequested : 1;
  const deliveryStats = summarize(delivery);
  const playableStats = summarize(playable);
  const audioStats = summarize(audio);
  const rssEnd = pid ? safeRssMb(pid) : null;
  const rssPeak = sampler ? round(sampler.peakKb() / 1024, 1) : rssEnd;
  if (memoryTripped || (rssPeak ?? 0) > 512) breakReason = breakReason ?? `RSS peaked at ${rssPeak ?? "?"} MB`;
  if (serverGone) breakReason = breakReason ?? "server exited";
  if (!breakReason && listeners.length === 0) breakReason = "no listeners connected";
  if (!breakReason && connectRate > CONNECT_BREAK) breakReason = `connect failure rate ${(connectRate * 100).toFixed(1)}%`;
  if (!breakReason && errorRate > ERROR_BREAK) breakReason = `error rate ${(errorRate * 100).toFixed(1)}%`;
  if (!breakReason && disconnectRate > ERROR_BREAK) breakReason = `disconnect rate ${(disconnectRate * 100).toFixed(1)}%`;
  if (!live && !breakReason && (deliveryStats.p95 ?? 0) > DELIVERY_P95_BREAK_MS) {
    breakReason = `delivery p95 ${Math.round(deliveryStats.p95 ?? 0)} ms`;
  }
  if (!live && !breakReason && (audioStats.p95 ?? 0) > AUDIO_P95_BREAK_MS) {
    breakReason = `audio p95 ${Math.round(audioStats.p95 ?? 0)} ms`;
  }
  if (!live && !breakReason && (playableStats.p95 ?? 0) > PLAYABLE_P95_BREAK_MS) {
    breakReason = `playable p95 ${Math.round(playableStats.p95 ?? 0)} ms`;
  }

  const translateValues = perLine.map((line) => line.translate).filter((value): value is number => value !== null);
  const ttsValues = perLine.map((line) => line.tts).filter((value): value is number => value !== null);
  const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  const avgBusy = busyCpu.length ? busyCpu.reduce((sum, value) => sum + value, 0) / busyCpu.length : null;
  const peakBusy = busyCpu.length ? Math.max(...busyCpu) : null;

  for (const listener of listeners) listener.close();
  if (host && host.readyState === WebSocket.OPEN) host.close();
  await sleep(200);

  return {
    listenersRequested,
    listenersConnected: listeners.length,
    connectFailures: failures,
    lines: lineCountDone,
    deliveryMs: {
      p50: round(deliveryStats.p50),
      p95: round(deliveryStats.p95),
      n: deliveryStats.n,
    },
    playableMs: {
      p50: round(playableStats.p50),
      p95: round(playableStats.p95),
      n: playableStats.n,
    },
    audioMs: {
      p50: round(audioStats.p50),
      p95: round(audioStats.p95),
      n: audioStats.n,
    },
    byLanguage: Object.fromEntries(
      CODES.map((lang) => {
        const bucket = byLanguage.get(lang);
        return [
          lang,
          {
            listeners: counts.get(lang) ?? 0,
            playableP50: round(bucket ? percentile(bucket.playable, 50) : null),
            audioP50: round(bucket ? percentile(bucket.audio, 50) : null),
          },
        ];
      }),
    ),
    errors,
    errorRate: round(errorRate, 4) ?? 0,
    disconnects,
    disconnectRate: round(disconnectRate, 4) ?? 0,
    rssMb: { start: rssStart, peak: rssPeak, end: rssEnd },
    cpuPercentOfOneCore: {
      avgBusy: round(avgBusy, 1),
      peak: round(peakBusy, 1),
    },
    cpuThrottleMs: null,
    externalPerLine: {
      translate: mean(translateValues) === null ? estimatedTranslate(perLine) : round(mean(translateValues), 2),
      tts: mean(ttsValues) === null ? estimatedTts(perLine) : round(mean(ttsValues), 2),
    },
    observedClipsPerLine: round(mean(perLine.map((line) => line.uniqueAudioUrls)), 2),
    perLine,
    broke: Boolean(breakReason),
    breakReason,
  };
}

function safeCpu(pid: number): number | null {
  try {
    return cpuSeconds(pid);
  } catch {
    return null;
  }
}

function distributeLines(steps: number, total: number): number[] {
  const plan = Array.from({ length: steps }, () => 0);
  const prefer = [2, 2, 1];
  let left = total;
  for (let index = 0; index < plan.length && left > 0; index += 1) {
    const give = Math.min(left, prefer[index] ?? 1);
    plan[index] = give;
    left -= give;
  }
  return plan;
}

function isLocal(base: string): boolean {
  const host = new URL(base).hostname;
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
