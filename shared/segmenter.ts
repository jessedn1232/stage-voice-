export type FlushMode = "off" | "pause" | "end";

export interface SegmenterState {
  emitted: string;
}

export interface RecognitionUpdate {
  finals: string;
  interim: string;
  flush: FlushMode;
}

export interface SegmenterResult {
  state: SegmenterState;
  phrases: string[];
  interim: string;
}

export function createSegmenterState(): SegmenterState {
  return { emitted: "" };
}

export function normalizeSpeech(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function liveText(finals: string, interim: string): string {
  const finalText = normalizeSpeech(finals);
  const interimText = normalizeSpeech(interim);
  if (!finalText) return interimText;
  if (!interimText) return finalText;
  if (interimText.startsWith(finalText)) return interimText;
  if (finalText.endsWith(interimText)) return finalText;
  return normalizeSpeech(`${finalText} ${interimText}`);
}

function unsent(emitted: string, live: string): string {
  const done = normalizeSpeech(emitted);
  const current = normalizeSpeech(live);
  if (!done) return current;
  if (current.startsWith(done)) return current.slice(done.length).trim();
  if (!current || done.includes(current)) return "";
  const doneWords = done.split(" ");
  const liveWords = current.split(" ");
  let shared = 0;
  while (shared < doneWords.length && shared < liveWords.length && doneWords[shared] === liveWords[shared]) {
    shared += 1;
  }
  if (shared === 0) return current;
  return liveWords.slice(shared).join(" ");
}

function wordsOf(value: string): string[] {
  return value.split(/\s+/).filter(Boolean);
}

function acceptable(phrase: string): boolean {
  return phrase.replace(/[.!?,;:]+/g, "").trim().length >= 2;
}

function takeReady(fresh: string, flush: FlushMode): { phrases: string[]; rest: string } {
  const phrases: string[] = [];
  let rest = fresh.trim();
  const sentenceRe = /^(.+?[.!?])(?:\s+([\s\S]+))?$/;

  while (rest) {
    const words = wordsOf(rest);
    if (words.length >= 18) {
      const commaAt = rest.indexOf(",");
      const emit = commaAt >= 12 ? rest.slice(0, commaAt).trim() : words.slice(0, 12).join(" ");
      const remain = commaAt >= 12 ? rest.slice(commaAt + 1).trim() : words.slice(12).join(" ");
      if (!emit || emit === rest) break;
      phrases.push(emit);
      rest = remain;
      continue;
    }

    const match = rest.match(sentenceRe);
    if (match) {
      const sentence = match[1].trim();
      const after = (match[2] ?? "").trim();
      if (after) {
        phrases.push(sentence);
        rest = after;
        continue;
      }
      const sentenceWords = wordsOf(sentence);
      const mayFlush = flush === "end" || (flush === "pause" && sentenceWords.length >= 3);
      if (mayFlush) {
        phrases.push(sentence);
        rest = "";
      }
      break;
    }

    const mayFlush = flush === "end" ? words.length >= 1 : flush === "pause" && words.length >= 3;
    if (mayFlush) {
      phrases.push(rest.trim());
      rest = "";
    }
    break;
  }

  return { phrases: phrases.filter(acceptable), rest };
}

/**
 * Turn rolling speech-recognition text into phrase-sized chunks.
 * Completed sentences emit immediately. A settled clause emits on a short
 * pause. A long run-on is cut so translation does not wait for silence.
 */
export function consumeRecognition(state: SegmenterState, update: RecognitionUpdate): SegmenterResult {
  const live = liveText(update.finals, update.interim);
  const fresh = unsent(state.emitted, live);
  const { phrases, rest } = takeReady(fresh, update.flush);
  let emitted = state.emitted;
  for (const phrase of phrases) {
    emitted = normalizeSpeech(`${emitted} ${phrase}`);
  }
  return {
    state: { emitted },
    phrases,
    interim: rest,
  };
}
