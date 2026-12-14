import { translateCode, type LangCode } from "../shared/languages";
import type { FreeTranslation } from "../shared/translate";
import { withTimeout } from "./timeout";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function googleText(payload: unknown): string {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) return "";
  const parts: string[] = [];
  for (const row of payload[0]) {
    if (Array.isArray(row) && typeof row[0] === "string") parts.push(row[0]);
  }
  return parts.join("").trim();
}

function memoryText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const data = (payload as { responseData?: { translatedText?: unknown }; responseStatus?: unknown }).responseData;
  const text = typeof data?.translatedText === "string" ? data.translatedText.trim() : "";
  if (!text || /MYMEMORY WARNING/i.test(text) || /QUERY LENGTH LIMIT/i.test(text)) return "";
  return text;
}

async function googleTranslate(
  text: string,
  source: LangCode,
  target: LangCode,
  fetchImpl: typeof fetch,
): Promise<string> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${translateCode(source)}&tl=${translateCode(target)}&dt=t&q=${encodeURIComponent(text)}`;
  const response = await withTimeout(
    fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } }),
    8000,
    "google translate",
  );
  if (!response.ok) throw new Error(`google translate ${response.status}`);
  return googleText(await response.json());
}

async function memoryTranslate(
  text: string,
  source: LangCode,
  target: LangCode,
  fetchImpl: typeof fetch,
): Promise<string> {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${translateCode(source)}|${translateCode(target)}`;
  const response = await withTimeout(
    fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } }),
    8000,
    "mymemory",
  );
  if (!response.ok) throw new Error(`mymemory ${response.status}`);
  return memoryText(await response.json());
}

/** Google Translate first, then MyMemory. Throws when both are unreachable. */
export async function translateFreeChain(
  text: string,
  source: LangCode,
  target: LangCode,
  fetchImpl: typeof fetch = fetch,
): Promise<FreeTranslation> {
  try {
    const translated = await googleTranslate(text, source, target, fetchImpl);
    if (translated) return { text: translated, engine: "google" };
  } catch (error) {
    console.error(`[stagevoice] google translate failed: ${error instanceof Error ? error.message : "error"}`);
  }
  try {
    const translated = await memoryTranslate(text, source, target, fetchImpl);
    if (translated) return { text: translated, engine: "mymemory" };
  } catch (error) {
    console.error(`[stagevoice] mymemory failed: ${error instanceof Error ? error.message : "error"}`);
  }
  throw new Error("free translation unavailable");
}
