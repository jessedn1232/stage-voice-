import type { TranslationEngine } from "./engines";
import { fixHungarianArticles, protectTerms, restoreTerms, normalizeGlossary } from "./glossary";
import { langLabel, type LangCode } from "./languages";
import { lookupPhrase } from "./phrasebook";

export type TranslateSuccess = {
  ok: true;
  text: string;
  engine: TranslationEngine;
};

export type TranslateFailure = {
  ok: false;
  error: "empty" | "needs-neural" | "failed";
  message: string;
};

export type TranslateResult = TranslateSuccess | TranslateFailure;

export interface FreeTranslation {
  text: string;
  engine: "google" | "mymemory";
}

export type FreeTranslator = (
  text: string,
  sourceLang: LangCode,
  targetLang: LangCode,
) => Promise<FreeTranslation>;

export function buildSystemPrompt(source: LangCode, target: LangCode, tokens: readonly string[]): string {
  const tokenLine = tokens.length
    ? `Keep these placeholder tokens exactly as written, including digits: ${tokens.join(", ")}. They stand for brand names and must not be translated, corrected, or split.`
    : "There are no placeholder tokens in this line.";
  return [
    `You are a live interpreter translating speech from ${langLabel(source)} to ${langLabel(target)} for people listening on headphones.`,
    "Write only the translation. No quotes, labels, or explanations.",
    "Use natural spoken language and keep the original sentence breaks.",
    tokenLine,
  ].join("\n");
}

function deliver(text: string, engine: TranslationEngine, target: LangCode): TranslateSuccess {
  return { ok: true, text: target === "hu" ? fixHungarianArticles(text) : text, engine };
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("«") && trimmed.endsWith("»"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export async function translateText(input: {
  text: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  glossary?: readonly string[];
  mode: TranslationEngine | "free";
  complete?: (system: string, user: string) => Promise<string>;
  freeTranslate?: FreeTranslator;
}): Promise<TranslateResult> {
  const text = input.text.replace(/\s+/g, " ").trim();
  if (!text) {
    return { ok: false, error: "empty", message: "Nothing to translate." };
  }
  if (text.length > 1200) {
    return { ok: false, error: "failed", message: "That line is too long to translate in one pass." };
  }
  if (input.sourceLang === input.targetLang) {
    return deliver(text, "offline", input.targetLang);
  }

  const glossary = normalizeGlossary(input.glossary ? [...input.glossary] : undefined);

  if (input.mode === "free") {
    const protectedText = protectTerms(text, glossary);
    if (input.freeTranslate) {
      try {
        const translated = await input.freeTranslate(protectedText.text, input.sourceLang, input.targetLang);
        const restored = restoreTerms(stripWrappingQuotes(translated.text), protectedText.tokens).trim();
        if (restored) return deliver(restored, translated.engine, input.targetLang);
      } catch {
        /* phrasebook below covers a dead network */
      }
    }
    const phrase = lookupPhrase(text, input.sourceLang, input.targetLang);
    if (phrase) return deliver(phrase, "offline", input.targetLang);
    return {
      ok: false,
      error: "failed",
      message: "Live translation is unreachable right now. Try that line again.",
    };
  }

  if (input.mode === "offline") {
    const phrase = lookupPhrase(text, input.sourceLang, input.targetLang);
    if (!phrase) {
      return {
        ok: false,
        error: "needs-neural",
        message:
          "This line is outside the offline phrasebook. Add OPENAI_API_KEY for live neural translation of free speech, or send the demo phrase.",
      };
    }
    return deliver(phrase, "offline", input.targetLang);
  }

  if (!input.complete) {
    return { ok: false, error: "failed", message: "Neural translation is not configured." };
  }

  const protectedText = protectTerms(text, glossary);
  try {
    const system = buildSystemPrompt(input.sourceLang, input.targetLang, protectedText.tokens.map((token) => token.token));
    const raw = await input.complete(system, protectedText.text);
    const cleaned = stripWrappingQuotes(raw);
    if (!cleaned) {
      return { ok: false, error: "failed", message: "The translator returned an empty line." };
    }
    return deliver(restoreTerms(cleaned, protectedText.tokens), "openai", input.targetLang);
  } catch {
    return { ok: false, error: "failed", message: "Neural translation failed. Try the line again." };
  }
}
