import type { LangCode } from "@shared/languages";
import { isCustomRoomCode, isHostSecret, normalizeRoomCode } from "@shared/rooms";
import { api } from "../api";
import { loadGlossary } from "./glossaryStore";

const SECRET_KEY = "stagevoice.hostSecret";
const CODE_KEY = "stagevoice.roomCode";
const LISTENER_KEY = "stagevoice.listenerId";

export function hostSecret(): string {
  try {
    const existing = localStorage.getItem(SECRET_KEY);
    if (existing && isHostSecret(existing)) return existing;
    const created = crypto.randomUUID();
    localStorage.setItem(SECRET_KEY, created);
    return created;
  } catch {
    return "stagevoice-local-host";
  }
}

export function rememberedRoomCode(): string {
  try {
    const value = localStorage.getItem(CODE_KEY) ?? "";
    return isCustomRoomCode(value) ? normalizeRoomCode(value) : "";
  } catch {
    return "";
  }
}

export function rememberRoomCode(code: string) {
  try {
    if (isCustomRoomCode(code)) localStorage.setItem(CODE_KEY, normalizeRoomCode(code));
  } catch {
    /* private mode */
  }
}

export function listenerKey(): string {
  try {
    const existing = localStorage.getItem(LISTENER_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) return existing;
    const created = crypto.randomUUID();
    localStorage.setItem(LISTENER_KEY, created);
    return created;
  } catch {
    return "listener-local";
  }
}

export function hostHeaders(): Record<string, string> {
  return { "Content-Type": "application/json", "x-host-secret": hostSecret() };
}

export async function startHostRoom(input?: {
  code?: string;
  sourceLang?: LangCode;
  targetLang?: LangCode;
  glossary?: string[];
  languageRooms?: LangCode[];
}) {
  const code = input?.code?.trim() ? normalizeRoomCode(input.code) : "";
  if (code && !isCustomRoomCode(code)) {
    throw new Error("Use a room name like vital-team: 3–32 letters, numbers, and hyphens.");
  }
  const room = await api<{ code: string }>("/api/rooms", {
    method: "POST",
    headers: hostHeaders(),
    body: JSON.stringify({
      sourceLang: input?.sourceLang ?? "en",
      targetLang: input?.targetLang ?? "hu",
      glossary: input?.glossary ?? loadGlossary(),
      languageRooms: input?.languageRooms,
      hostSecret: hostSecret(),
      ...(code ? { code } : {}),
    }),
  });
  if (code) rememberRoomCode(code);
  return room;
}
