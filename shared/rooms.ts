import { normalizeGlossary } from "./glossary";
import { isLangCode, type LangCode } from "./languages";
import type { WireSegment } from "./wire";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_SEGMENTS = 200;

export interface RoomPublic {
  code: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  glossary: string[];
  paused: boolean;
  createdAt: number;
  updatedAt: number;
  listenerCount: number;
  segments: WireSegment[];
}

interface RoomInternal {
  code: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  glossary: string[];
  paused: boolean;
  createdAt: number;
  updatedAt: number;
  listeners: Set<string>;
  segments: WireSegment[];
}

export interface RoomStoreOptions {
  now?: () => number;
  code?: () => string;
  random?: () => number;
}

export interface RoomStore {
  create(input?: { sourceLang?: LangCode; targetLang?: LangCode; glossary?: string[] }): RoomPublic;
  get(code: string): RoomPublic | null;
  addListener(code: string, id: string): number | null;
  removeListener(code: string, id: string): number | null;
  setPaused(code: string, paused: boolean): boolean;
  setLanguages(code: string, source: LangCode, target: LangCode): boolean;
  setGlossary(code: string, terms: readonly string[]): string[] | null;
  addSegment(code: string, segment: WireSegment): WireSegment | null;
  listenerCount(code: string): number;
}

function randomCode(random: () => number): string {
  let code = "";
  for (let index = 0; index < 6; index += 1) {
    code += ALPHABET[Math.floor(random() * ALPHABET.length)];
  }
  return code;
}

function toPublic(room: RoomInternal): RoomPublic {
  return {
    code: room.code,
    sourceLang: room.sourceLang,
    targetLang: room.targetLang,
    glossary: [...room.glossary],
    paused: room.paused,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    listenerCount: room.listeners.size,
    segments: room.segments.map((segment) => ({ ...segment })),
  };
}

export function normalizeRoomCode(value: string): string {
  return value.trim().toUpperCase();
}

export function isRoomCode(value: string): boolean {
  return /^[A-HJ-NP-Z2-9]{6}$/.test(normalizeRoomCode(value));
}

export function createRoomStore(options: RoomStoreOptions = {}): RoomStore {
  const rooms = new Map<string, RoomInternal>();
  const now = () => options.now?.() ?? Date.now();
  const random = options.random ?? Math.random;
  const nextCode = options.code ?? (() => randomCode(random));

  function prune(current: number) {
    for (const [code, room] of rooms) {
      if (current - room.updatedAt > ROOM_TTL_MS) rooms.delete(code);
    }
  }

  function touch(room: RoomInternal) {
    room.updatedAt = now();
  }

  return {
    create(input = {}) {
      const current = now();
      prune(current);
      let code = "";
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = normalizeRoomCode(nextCode());
        if (!rooms.has(candidate) && isRoomCode(candidate)) {
          code = candidate;
          break;
        }
      }
      if (!code) throw new Error("Could not allocate a room code");
      const sourceLang = input.sourceLang && isLangCode(input.sourceLang) ? input.sourceLang : "en";
      let targetLang = input.targetLang && isLangCode(input.targetLang) ? input.targetLang : "hu";
      if (targetLang === sourceLang) targetLang = sourceLang === "hu" ? "en" : "hu";
      const room: RoomInternal = {
        code,
        sourceLang,
        targetLang,
        glossary: normalizeGlossary(input.glossary),
        paused: false,
        createdAt: current,
        updatedAt: current,
        listeners: new Set(),
        segments: [],
      };
      rooms.set(code, room);
      return toPublic(room);
    },
    get(code) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      if (now() - room.updatedAt > ROOM_TTL_MS) {
        rooms.delete(room.code);
        return null;
      }
      return toPublic(room);
    },
    addListener(code, id) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      room.listeners.add(id);
      touch(room);
      return room.listeners.size;
    },
    removeListener(code, id) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      room.listeners.delete(id);
      touch(room);
      return room.listeners.size;
    },
    setPaused(code, paused) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return false;
      room.paused = paused;
      touch(room);
      return true;
    },
    setLanguages(code, source, target) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room || source === target) return false;
      room.sourceLang = source;
      room.targetLang = target;
      touch(room);
      return true;
    },
    setGlossary(code, terms) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      room.glossary = normalizeGlossary([...terms]);
      touch(room);
      return [...room.glossary];
    },
    addSegment(code, segment) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      room.segments.push({ ...segment });
      if (room.segments.length > MAX_SEGMENTS) {
        room.segments.splice(0, room.segments.length - MAX_SEGMENTS);
      }
      touch(room);
      return { ...segment };
    },
    listenerCount(code) {
      return rooms.get(normalizeRoomCode(code))?.listeners.size ?? 0;
    },
  };
}
