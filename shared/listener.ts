import { langNative, type LangCode } from "./languages";

export interface ListenerSegment {
  sourceText: string;
  translatedText: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  audioUrl: string | null;
}

export type ListenerPlan =
  | { action: "use"; text: string; audioUrl: string | null }
  | { action: "render"; text: string; sourceLang: LangCode; targetLang: LangCode };

/**
 * Room broadcasts one translation. A listener who picked that language plays it
 * as-is. Any other choice is rendered from the original line.
 */
export function planListenerLine(segment: ListenerSegment, hear: LangCode): ListenerPlan {
  if (segment.targetLang === hear) {
    return { action: "use", text: segment.translatedText, audioUrl: segment.audioUrl };
  }
  return {
    action: "render",
    text: segment.sourceText,
    sourceLang: segment.sourceLang,
    targetLang: hear,
  };
}

/** What the listening page tells someone about the voice in their headphones. */
export function listenerStatusNote(sourceLang: LangCode, hear: LangCode): string {
  if (sourceLang === hear) return "Speaker is already using this language.";
  return `You hear only the translated voice in ${langNative(hear)}. Never the original.`;
}
