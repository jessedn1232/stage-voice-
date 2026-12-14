const STOP = new Set([
  "the", "and", "for", "that", "this", "with", "from", "your", "you", "are", "was", "were", "have", "has",
  "egy", "hogy", "mint", "nem", "van", "vagy", "ez", "azt", "és",
  "les", "des", "une", "pour", "dans", "avec", "que", "qui", "est",
  "los", "las", "una", "para", "con", "por", "del",
  "und", "der", "die", "das", "ein", "eine", "für", "mit", "nicht",
  "che", "non", "per", "con", "una", "del",
  "não", "uma", "para", "com", "que", "dos",
  "nie", "się", "jest", "oraz",
  "это", "как", "для", "что", "или",
]);

function tokensOf(sentence: string): string[] {
  const words = sentence.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  const kept = words.filter((word) => !STOP.has(word));
  if (kept.length > 0) return kept;
  const chars = [...sentence].filter((char) => /\p{L}/u.test(char));
  const grams: string[] = [];
  for (let index = 0; index < chars.length - 1; index += 1) {
    grams.push(chars[index] + chars[index + 1]);
  }
  return grams;
}

function similarity(left: readonly string[], right: readonly string[]): number {
  if (left.length === 0 || right.length === 0) return 0;
  const rightSet = new Set(right);
  let shared = 0;
  for (const token of left) {
    if (rightSet.has(token)) shared += 1;
  }
  if (shared === 0) return 0;
  return shared / (Math.log(left.length + 1) + Math.log(right.length + 1));
}

/**
 * Extractive summary: TextRank over sentence overlap, plus word frequency
 * so a repeated point still surfaces when sentences barely overlap.
 * No model and no network.
 */
export function selectKeySentences(sentences: readonly string[], limit = 3): string[] {
  const clean = sentences.map((sentence) => sentence.trim()).filter(Boolean);
  const count = Math.max(1, limit);
  if (clean.length <= count) return clean;

  const bags = clean.map(tokensOf);
  const frequency = new Map<string, number>();
  for (const bag of bags) {
    for (const token of new Set(bag)) frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }

  const size = clean.length;
  const weights = bags.map((left, row) => bags.map((right, column) => (row === column ? 0 : similarity(left, right))));
  const scores = new Array<number>(size).fill(1);
  const damping = 0.85;
  for (let iteration = 0; iteration < 24; iteration += 1) {
    const next = scores.map((_, row) => {
      let incoming = 0;
      for (let column = 0; column < size; column += 1) {
        const edge = weights[column][row];
        if (!edge) continue;
        const outbound = weights[column].reduce((sum, value) => sum + value, 0);
        if (outbound > 0) incoming += (edge / outbound) * scores[column];
      }
      return (1 - damping) + damping * incoming;
    });
    for (let index = 0; index < size; index += 1) scores[index] = next[index];
  }

  const ranked = scores
    .map((score, index) => {
      const bag = bags[index];
      const freq = bag.length === 0 ? 0 : bag.reduce((sum, token) => sum + (frequency.get(token) ?? 0), 0) / bag.length;
      return { index, score: score + freq };
    })
    .sort((left, right) => right.score - left.score || left.index - right.index);

  return ranked
    .slice(0, count)
    .map((item) => item.index)
    .sort((left, right) => left - right)
    .map((index) => clean[index]);
}
