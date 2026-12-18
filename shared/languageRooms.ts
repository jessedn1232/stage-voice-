import { isLangCode, LANGS, langLabel, type LangCode } from "./languages";

/** Highlighted on a new event, together with the spoken and heard languages. */
export const LANGUAGE_ROOM_DEFAULTS: readonly LangCode[] = ["en", "hu", "es", "fr", "de", "ro"];

export const ZOOM_MUTE_CUE = "Mute Zoom audio while you listen so the voices do not overlap.";

const ZOOM_CHAT_MUTE_LINE = "Mute Zoom audio while you listen, and use earbuds, so the voices do not overlap.";

export function normalizeLanguageRooms(input: readonly unknown[], source: LangCode, target: LangCode): LangCode[] {
  const picked = new Set<LangCode>();
  for (const value of input) {
    if (isLangCode(value)) picked.add(value);
  }
  picked.add(source);
  picked.add(target);
  return LANGS.filter((lang) => picked.has(lang.code)).map((lang) => lang.code);
}

export function defaultLanguageRooms(source: LangCode, target: LangCode): LangCode[] {
  return normalizeLanguageRooms(LANGUAGE_ROOM_DEFAULTS, source, target);
}

export function languageRoomSummary(langs: readonly LangCode[]): string {
  const names = langs.map((lang) => langLabel(lang));
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} +${names.length - 3}`;
}

/** English name, with the native name when it differs, for a chat line. */
export function languageRoomLinkLabel(code: LangCode): string {
  const lang = LANGS.find((item) => item.code === code);
  if (!lang) return code;
  if (lang.native.toLowerCase() === lang.label.toLowerCase()) return lang.label;
  return `${lang.label} (${lang.native})`;
}

export function languageRoomUrl(lobbyUrl: string, lang: LangCode): string {
  const hashIndex = lobbyUrl.indexOf("#");
  const hash = hashIndex >= 0 ? lobbyUrl.slice(hashIndex) : "";
  const base = hashIndex >= 0 ? lobbyUrl.slice(0, hashIndex) : lobbyUrl;
  const joiner = base.includes("?") ? "&" : "?";
  return `${base}${joiner}lang=${encodeURIComponent(lang)}${hash}`;
}

/**
 * A direct language room is `?lang=hu` or `/listen/<code>/hu`.
 * The query wins when both are present.
 */
export function languageFromLocation(pathname: string, search: string): LangCode | null {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get("lang");
  if (isLangCode(query)) return query;
  const parts = pathname.split("/").filter(Boolean);
  const pathLang = parts[0] === "listen" ? parts[2] : undefined;
  return isLangCode(pathLang) ? pathLang : null;
}

export function formatZoomChat(lobbyUrl: string, rooms: readonly LangCode[] = []): string {
  const lines = ["Hear this meeting in your language with Vital Voice:", lobbyUrl];
  if (rooms.length > 0) {
    lines.push("", "Language rooms:");
    for (const lang of rooms) {
      lines.push(`${languageRoomLinkLabel(lang)}: ${languageRoomUrl(lobbyUrl, lang)}`);
    }
  }
  lines.push("", ZOOM_CHAT_MUTE_LINE);
  return lines.join("\n");
}

export interface LanguageRoomCount {
  lang: LangCode;
  count: number;
}

/** Offered rooms first (including zeros), then anyone who joined a room that is not offered. */
export function languageRoomCounts(
  offered: readonly LangCode[],
  byLanguage: readonly { lang: LangCode; count: number }[],
): LanguageRoomCount[] {
  const counts = new Map<LangCode, number>();
  for (const item of byLanguage) {
    if (!isLangCode(item.lang) || item.count <= 0) continue;
    counts.set(item.lang, item.count);
  }
  const order: LangCode[] = [];
  for (const lang of offered) {
    if (isLangCode(lang) && !order.includes(lang)) order.push(lang);
  }
  for (const lang of counts.keys()) {
    if (!order.includes(lang)) order.push(lang);
  }
  return order.map((lang) => ({ lang, count: counts.get(lang) ?? 0 }));
}
