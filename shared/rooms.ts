import { normalizeGlossary } from "./glossary";
import { defaultLanguageRooms, normalizeLanguageRooms } from "./languageRooms";
import { isLangCode, LANGS, type LangCode } from "./languages";
import type { AudienceQuestion, LanguageCount, WireSegment } from "./wire";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_SEGMENTS = 200;
const MAX_TRANSCRIPT = 800;
const MAX_QUESTIONS = 100;

export const QUESTION_MAX_LENGTH = 280;
export const QUESTION_MIN_GAP_MS = 15_000;
export const QUESTION_WINDOW_MS = 10 * 60 * 1000;
export const QUESTION_MAX_IN_WINDOW = 6;

export interface TranscriptLine {
  id: string;
  text: string;
  lang: LangCode;
  createdAt: number;
}

export interface RoomPublic {
  code: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  glossary: string[];
  languageRooms: LangCode[];
  paused: boolean;
  createdAt: number;
  updatedAt: number;
  listenerCount: number;
  byLanguage: LanguageCount[];
  questions: AudienceQuestion[];
  segments: WireSegment[];
}

interface RoomInternal {
  code: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  glossary: string[];
  languageRooms: LangCode[];
  paused: boolean;
  createdAt: number;
  updatedAt: number;
  hostSecret: string;
  listeners: Map<string, LangCode | null>;
  segments: WireSegment[];
  transcript: TranscriptLine[];
  questions: AudienceQuestion[];
  questionHits: Map<string, number[]>;
}

export interface RoomStoreOptions {
  now?: () => number;
  code?: () => string;
  random?: () => number;
}

export interface OpenRoomInput {
  code: string;
  hostSecret: string;
  sourceLang?: LangCode;
  targetLang?: LangCode;
  glossary?: string[];
  languageRooms?: readonly unknown[];
}

export type OpenRoomResult =
  | { ok: true; room: RoomPublic; reclaimed: boolean }
  | { ok: false; error: "invalid-code" | "conflict" };

export type QuestionGate =
  | { ok: true }
  | { ok: false; error: "not-found" | "empty" | "length" | "rate" };

export interface RoomStore {
  create(input?: {
    sourceLang?: LangCode;
    targetLang?: LangCode;
    glossary?: string[];
    hostSecret?: string;
    languageRooms?: readonly unknown[];
  }): RoomPublic;
  openCustom(input: OpenRoomInput): OpenRoomResult;
  get(code: string): RoomPublic | null;
  hostSecret(code: string): string;
  addListener(code: string, id: string): number | null;
  removeListener(code: string, id: string): number | null;
  setListenerLang(code: string, id: string, lang: LangCode | null): LanguageCount[] | null;
  setPaused(code: string, paused: boolean): boolean;
  setLanguages(code: string, source: LangCode, target: LangCode): boolean;
  setLanguageRooms(code: string, languages: readonly unknown[]): LangCode[] | null;
  setGlossary(code: string, terms: readonly string[]): string[] | null;
  addSegment(code: string, segment: WireSegment): WireSegment | null;
  transcript(code: string): TranscriptLine[] | null;
  reserveQuestion(code: string, listenerId: string, text: string): QuestionGate;
  pushQuestion(code: string, question: AudienceQuestion): AudienceQuestion | null;
  setQuestionStatus(code: string, id: string, status: AudienceQuestion["status"]): AudienceQuestion | null;
  listenerCount(code: string): number;
}

function randomCode(random: () => number): string {
  let code = "";
  for (let index = 0; index < 6; index += 1) {
    code += ALPHABET[Math.floor(random() * ALPHABET.length)];
  }
  return code;
}

function byLanguage(room: RoomInternal): LanguageCount[] {
  const counts = new Map<LangCode, number>();
  for (const lang of room.listeners.values()) {
    if (!lang) continue;
    counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }
  return LANGS.flatMap((lang) => {
    const count = counts.get(lang.code) ?? 0;
    return count > 0 ? [{ lang: lang.code, count }] : [];
  });
}

function toPublic(room: RoomInternal): RoomPublic {
  return {
    code: room.code,
    sourceLang: room.sourceLang,
    targetLang: room.targetLang,
    glossary: [...room.glossary],
    languageRooms: [...room.languageRooms],
    paused: room.paused,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    listenerCount: room.listeners.size,
    byLanguage: byLanguage(room),
    questions: room.questions.map((question) => ({ ...question })),
    segments: room.segments.map((segment) => ({ ...segment })),
  };
}

export function normalizeRoomCode(value: string): string {
  const trimmed = value.trim();
  if (/^[A-HJ-NP-Z2-9]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  return trimmed
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export function isCustomRoomCode(value: string): boolean {
  const code = normalizeRoomCode(value);
  if (/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return false;
  return code.length >= 3 && code.length <= 32 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code);
}

export function isRoomCode(value: string): boolean {
  const code = normalizeRoomCode(value);
  return /^[A-HJ-NP-Z2-9]{6}$/.test(code) || isCustomRoomCode(code);
}

export function isHostSecret(value: string): boolean {
  return /^[A-Za-z0-9_-]{16,80}$/.test(value);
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

  function live(code: string): RoomInternal | null {
    const room = rooms.get(normalizeRoomCode(code));
    if (!room) return null;
    if (now() - room.updatedAt > ROOM_TTL_MS) {
      rooms.delete(room.code);
      return null;
    }
    return room;
  }

  function touch(room: RoomInternal) {
    room.updatedAt = now();
  }

  function pair(sourceInput: LangCode | undefined, targetInput: LangCode | undefined): [LangCode, LangCode] {
    const sourceLang = sourceInput && isLangCode(sourceInput) ? sourceInput : "en";
    let targetLang = targetInput && isLangCode(targetInput) ? targetInput : "hu";
    if (targetLang === sourceLang) targetLang = sourceLang === "hu" ? "en" : "hu";
    return [sourceLang, targetLang];
  }

  function blank(
    code: string,
    sourceLang: LangCode,
    targetLang: LangCode,
    glossary: string[] | undefined,
    secret: string,
    current: number,
  ): RoomInternal {
    return {
      code,
      sourceLang,
      targetLang,
      glossary: normalizeGlossary(glossary),
      languageRooms: defaultLanguageRooms(sourceLang, targetLang),
      paused: false,
      createdAt: current,
      updatedAt: current,
      hostSecret: secret,
      listeners: new Map(),
      segments: [],
      transcript: [],
      questions: [],
      questionHits: new Map(),
    };
  }

  return {
    create(input = {}) {
      const current = now();
      prune(current);
      let code = "";
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = normalizeRoomCode(nextCode());
        if (!rooms.has(candidate) && /^[A-HJ-NP-Z2-9]{6}$/.test(candidate)) {
          code = candidate;
          break;
        }
      }
      if (!code) throw new Error("Could not allocate a room code");
      const [sourceLang, targetLang] = pair(input.sourceLang, input.targetLang);
      const secret = input.hostSecret && isHostSecret(input.hostSecret) ? input.hostSecret : "";
      const room = blank(code, sourceLang, targetLang, input.glossary, secret, current);
      if (input.languageRooms) room.languageRooms = normalizeLanguageRooms(input.languageRooms, sourceLang, targetLang);
      rooms.set(code, room);
      return toPublic(room);
    },
    openCustom(input) {
      const current = now();
      prune(current);
      const code = normalizeRoomCode(input.code);
      if (!isCustomRoomCode(code) || !isHostSecret(input.hostSecret)) {
        return { ok: false, error: "invalid-code" };
      }
      const existing = rooms.get(code);
      if (existing) {
        if (current - existing.updatedAt > ROOM_TTL_MS) {
          rooms.delete(code);
        } else if (existing.hostSecret && existing.hostSecret !== input.hostSecret) {
          return { ok: false, error: "conflict" };
        } else {
          existing.hostSecret = input.hostSecret;
          if (input.languageRooms) {
            existing.languageRooms = normalizeLanguageRooms(input.languageRooms, existing.sourceLang, existing.targetLang);
          }
          touch(existing);
          return { ok: true, room: toPublic(existing), reclaimed: true };
        }
      }
      const [sourceLang, targetLang] = pair(input.sourceLang, input.targetLang);
      const room = blank(code, sourceLang, targetLang, input.glossary, input.hostSecret, current);
      if (input.languageRooms) room.languageRooms = normalizeLanguageRooms(input.languageRooms, sourceLang, targetLang);
      rooms.set(code, room);
      return { ok: true, room: toPublic(room), reclaimed: false };
    },
    get(code) {
      const room = live(code);
      return room ? toPublic(room) : null;
    },
    hostSecret(code) {
      return live(code)?.hostSecret ?? "";
    },
    addListener(code, id) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      if (!room.listeners.has(id)) room.listeners.set(id, null);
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
    setListenerLang(code, id, lang) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room || !room.listeners.has(id)) return null;
      if (lang !== null && !isLangCode(lang)) return null;
      room.listeners.set(id, lang);
      touch(room);
      return byLanguage(room);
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
      room.languageRooms = normalizeLanguageRooms(room.languageRooms, source, target);
      touch(room);
      return true;
    },
    setLanguageRooms(code, languages) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      room.languageRooms = normalizeLanguageRooms(languages, room.sourceLang, room.targetLang);
      touch(room);
      return [...room.languageRooms];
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
      room.transcript.push({
        id: segment.id,
        text: segment.sourceText,
        lang: segment.sourceLang,
        createdAt: segment.createdAt,
      });
      if (room.transcript.length > MAX_TRANSCRIPT) {
        room.transcript.splice(0, room.transcript.length - MAX_TRANSCRIPT);
      }
      touch(room);
      return { ...segment };
    },
    transcript(code) {
      const room = live(code);
      if (!room) return null;
      return room.transcript.map((line) => ({ ...line }));
    },
    reserveQuestion(code, listenerId, text) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return { ok: false, error: "not-found" };
      const clean = text.replace(/\s+/g, " ").trim();
      if (!clean) return { ok: false, error: "empty" };
      if (clean.length > QUESTION_MAX_LENGTH) return { ok: false, error: "length" };
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(listenerId)) return { ok: false, error: "empty" };
      const current = now();
      const hits = (room.questionHits.get(listenerId) ?? []).filter((stamp) => current - stamp < QUESTION_WINDOW_MS);
      const last = hits[hits.length - 1];
      if ((last !== undefined && current - last < QUESTION_MIN_GAP_MS) || hits.length >= QUESTION_MAX_IN_WINDOW) {
        room.questionHits.set(listenerId, hits);
        return { ok: false, error: "rate" };
      }
      hits.push(current);
      room.questionHits.set(listenerId, hits);
      touch(room);
      return { ok: true };
    },
    pushQuestion(code, question) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      room.questions.push({ ...question });
      if (room.questions.length > MAX_QUESTIONS) {
        const dismissed = room.questions.findIndex((item) => item.status !== "open");
        room.questions.splice(dismissed >= 0 ? dismissed : 0, 1);
      }
      touch(room);
      return { ...question };
    },
    setQuestionStatus(code, id, status) {
      const room = rooms.get(normalizeRoomCode(code));
      if (!room) return null;
      const question = room.questions.find((item) => item.id === id);
      if (!question) return null;
      question.status = status;
      touch(room);
      return { ...question };
    },
    listenerCount(code) {
      return rooms.get(normalizeRoomCode(code))?.listeners.size ?? 0;
    },
  };
}
