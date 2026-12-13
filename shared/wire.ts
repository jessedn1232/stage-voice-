import type { TranslationEngine, VoiceEngine, VoiceLabel } from "./engines";
import type { LangCode } from "./languages";

export interface WireSegment {
  id: string;
  sourceText: string;
  translatedText: string;
  sourceLang: LangCode;
  targetLang: LangCode;
  createdAt: number;
  voiceEngine: VoiceEngine;
  translationEngine: TranslationEngine;
  audioUrl: string | null;
}

export interface RoomView {
  listenerCount: number;
  paused: boolean;
  sourceLang: LangCode;
  targetLang: LangCode;
  glossary: string[];
  segments: WireSegment[];
  voiceEngine: VoiceEngine;
  translationEngine: TranslationEngine;
  voiceLabel: VoiceLabel;
}

export type ServerMessage =
  | ({ type: "state" } & RoomView)
  | { type: "segment"; segment: WireSegment; listenerCount: number }
  | { type: "listeners"; listenerCount: number }
  | { type: "control"; paused: boolean }
  | { type: "config"; sourceLang: LangCode; targetLang: LangCode; glossary: string[] };

export function reduceRoom(state: RoomView | null, message: ServerMessage): RoomView | null {
  switch (message.type) {
    case "state":
      return {
        listenerCount: message.listenerCount,
        paused: message.paused,
        sourceLang: message.sourceLang,
        targetLang: message.targetLang,
        glossary: message.glossary,
        segments: message.segments,
        voiceEngine: message.voiceEngine,
        translationEngine: message.translationEngine,
        voiceLabel: message.voiceLabel,
      };
    case "segment": {
      if (!state) return state;
      if (state.segments.some((segment) => segment.id === message.segment.id)) {
        return { ...state, listenerCount: message.listenerCount };
      }
      return {
        ...state,
        listenerCount: message.listenerCount,
        segments: [...state.segments, message.segment].slice(-200),
      };
    }
    case "listeners":
      return state ? { ...state, listenerCount: message.listenerCount } : state;
    case "control":
      return state ? { ...state, paused: message.paused } : state;
    case "config":
      return state
        ? {
            ...state,
            sourceLang: message.sourceLang,
            targetLang: message.targetLang,
            glossary: message.glossary,
          }
        : state;
    default:
      return state;
  }
}
