import type { TranslationEngine, VoiceEngine, VoiceLabel } from "./engines";
import { defaultLanguageRooms } from "./languageRooms";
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

export interface AudienceQuestion {
  id: string;
  text: string;
  translatedText: string;
  sourceLang: LangCode;
  createdAt: number;
  status: "open" | "answered" | "dismissed";
}

export interface LanguageCount {
  lang: LangCode;
  count: number;
}

export interface RoomView {
  listenerCount: number;
  byLanguage: LanguageCount[];
  questions: AudienceQuestion[];
  paused: boolean;
  sourceLang: LangCode;
  targetLang: LangCode;
  glossary: string[];
  languageRooms: LangCode[];
  segments: WireSegment[];
  voiceEngine: VoiceEngine;
  translationEngine: TranslationEngine;
  voiceLabel: VoiceLabel;
}

export type ServerMessage =
  | ({ type: "state" } & RoomView)
  | { type: "segment"; segment: WireSegment; listenerCount: number }
  | { type: "listeners"; listenerCount: number; byLanguage: LanguageCount[] }
  | { type: "control"; paused: boolean }
  | { type: "config"; sourceLang: LangCode; targetLang: LangCode; glossary: string[]; languageRooms?: LangCode[] }
  | { type: "question"; question: AudienceQuestion };

export function reduceRoom(state: RoomView | null, message: ServerMessage): RoomView | null {
  switch (message.type) {
    case "state":
      return {
        listenerCount: message.listenerCount,
        byLanguage: message.byLanguage ?? [],
        questions: message.questions ?? [],
        paused: message.paused,
        sourceLang: message.sourceLang,
        targetLang: message.targetLang,
        glossary: message.glossary,
        languageRooms:
          message.languageRooms && message.languageRooms.length > 0
            ? message.languageRooms
            : defaultLanguageRooms(message.sourceLang, message.targetLang),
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
      return state
        ? { ...state, listenerCount: message.listenerCount, byLanguage: message.byLanguage ?? state.byLanguage }
        : state;
    case "question": {
      if (!state) return state;
      const exists = state.questions.some((question) => question.id === message.question.id);
      const questions = exists
        ? state.questions.map((question) => (question.id === message.question.id ? message.question : question))
        : [...state.questions, message.question];
      return { ...state, questions };
    }
    case "control":
      return state ? { ...state, paused: message.paused } : state;
    case "config":
      return state
        ? {
            ...state,
            sourceLang: message.sourceLang,
            targetLang: message.targetLang,
            glossary: message.glossary,
            languageRooms: message.languageRooms ?? state.languageRooms,
          }
        : state;
    default:
      return state;
  }
}
