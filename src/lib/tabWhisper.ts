import { TAB_BACKLOG, TAB_MODEL_READY, whisperLoadError, type WhisperWorkerOut } from "@shared/tabAudio";

const MAX_QUEUE = 3;

let worker: Worker | null = null;
let failing = false;
let readyPromise: Promise<void> | null = null;
let readyResolve: (() => void) | null = null;
let readyReject: ((error: Error) => void) | null = null;
let statusListener: (message: string) => void = () => undefined;
let nextId = 1;
let queued = 0;
let chain: Promise<unknown> = Promise.resolve();
const pending = new Map<number, { resolve: (text: string) => void; reject: (error: Error) => void }>();

function failReady(error: Error) {
  if (failing) return;
  failing = true;
  readyReject?.(error);
  readyReject = null;
  readyResolve = null;
  readyPromise = null;
  worker?.terminate();
  worker = null;
  for (const waiter of pending.values()) waiter.reject(error);
  pending.clear();
  statusListener(error.message);
  failing = false;
}

function ensureWorker(): Worker {
  if (worker) return worker;
  try {
    worker = new Worker(new URL("../workers/whisper.worker.ts", import.meta.url), { type: "module" });
  } catch {
    throw new Error(whisperLoadError("failed to start"));
  }
  worker.onmessage = (event: MessageEvent<WhisperWorkerOut>) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "progress") {
      statusListener(data.detail);
      return;
    }
    if (data.type === "ready") {
      statusListener(TAB_MODEL_READY);
      readyResolve?.();
      readyResolve = null;
      readyReject = null;
      return;
    }
    if (data.type === "result") {
      pending.get(data.id)?.resolve(data.text);
      pending.delete(data.id);
      return;
    }
    if (data.type === "error") {
      const error = new Error(data.message);
      if (data.id == null) failReady(error);
      else {
        pending.get(data.id)?.reject(error);
        pending.delete(data.id);
      }
    }
  };
  worker.onerror = () => {
    failReady(new Error(whisperLoadError("failed to start")));
  };
  return worker;
}

export function preloadTabModel(onStatus: (message: string) => void): Promise<void> {
  statusListener = onStatus;
  if (!readyPromise) {
    const current = ensureWorker();
    readyPromise = new Promise<void>((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
      current.postMessage({ type: "load" });
    });
  }
  return readyPromise;
}

export function transcribeTabAudio(audio: Float32Array, language: string): Promise<string> {
  if (queued >= MAX_QUEUE) return Promise.reject(new Error(TAB_BACKLOG));
  queued += 1;
  const run = async () => {
    await preloadTabModel(statusListener);
    const id = nextId;
    nextId += 1;
    const result = new Promise<string>((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
    const copy = new Float32Array(audio);
    ensureWorker().postMessage({ type: "transcribe", id, audio: copy, language }, [copy.buffer]);
    return result;
  };
  const job = chain.then(run, run);
  chain = job.then(
    () => undefined,
    () => undefined,
  );
  return job.finally(() => {
    queued -= 1;
  });
}
