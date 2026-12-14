export const DEFAULT_GLOSSARY = [
  "Vital Health",
  "VitalHealth Global",
  "Vital Sense",
  "Elite Pack",
  "Diamond",
] as const;

const MAX_TERMS = 40;
const MAX_TERM_LENGTH = 48;

export interface GlossaryToken {
  token: string;
  term: string;
}

export interface Protection {
  text: string;
  tokens: GlossaryToken[];
}

export function normalizeGlossary(input?: readonly string[]): string[] {
  const source = input ?? [...DEFAULT_GLOSSARY];
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of source) {
    const term = raw.trim().replace(/\s+/g, " ");
    if (term.length < 2 || term.length > MAX_TERM_LENGTH) continue;
    if (/ZGLOSSARY\d+Z/i.test(term) || /XHTERM\d+X/i.test(term)) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(term);
    if (terms.length >= MAX_TERMS) break;
  }
  return terms;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replace glossary terms with stable tokens so a translator cannot
 * paraphrase brand names. Longer terms win ("VitalHealth Global" before "Vital").
 */
export function protectTerms(input: string, glossary: readonly string[]): Protection {
  const terms = normalizeGlossary([...glossary]).sort((a, b) => b.length - a.length);
  let text = input;
  const tokens: GlossaryToken[] = [];
  terms.forEach((term, index) => {
    const token = `ZGLOSSARY${index}Z`;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, "giu");
    if (!pattern.test(text)) return;
    pattern.lastIndex = 0;
    text = text.replace(pattern, token);
    tokens.push({ token, term });
  });
  return { text, tokens };
}

const HU_VOWEL_SOUND = /^[aáeéiíoóöőuúüű]/i;

function startsWithVowel(term: string): boolean {
  return HU_VOWEL_SOUND.test(term.trim());
}

function hungarianArticle(article: string, needsAz: boolean): string {
  const capital = article[0] === article[0]?.toUpperCase();
  const allCaps = article === article.toUpperCase() && article.length > 1;
  if (needsAz) {
    if (allCaps) return "AZ";
    return capital ? "Az" : "az";
  }
  return capital ? "A" : "a";
}

/**
 * Hungarian uses "a" before a consonant and "az" before a vowel sound.
 * "A" at the start of a sentence becomes "Az". The check is the written
 * first letter (a á e é i í o ó ö ő u ú ü ű), which is the vowel sound
 * for the words Vital Voice speaks, including glossary terms.
 */
export function fixHungarianArticles(text: string): string {
  return text.replace(
    /(^|[^\p{L}\p{N}])(az|a)(\s+)(?=\p{L})/giu,
    (match, prefix: string, article: string, space: string, offset: number, full: string) => {
      const rest = full.slice(offset + match.length);
      const word = rest.match(/^[\p{L}\p{M}][\p{L}\p{M}\p{N}'’-]*/u)?.[0] ?? "";
      if (!word) return match;
      const needsAz = startsWithVowel(word);
      const isAz = article.toLowerCase() === "az";
      if (needsAz === isAz) return match;
      return `${prefix}${hungarianArticle(article, needsAz)}${space}`;
    },
  );
}

export function restoreTerms(text: string, tokens: readonly GlossaryToken[]): string {
  let restored = text;
  for (const { token, term } of tokens) {
    // Translators sometimes glue a suffix onto the placeholder ("ZGLOSSARY0Z-et").
    const pattern = new RegExp(`${escapeRegExp(token)}(?:-[\\p{L}]{1,16})?`, "giu");
    restored = restored.replace(pattern, term);
    if (startsWithVowel(term)) {
      // The placeholder starts with a consonant, so a translator writes "a".
      // A vowel-initial brand ("Elite Pack") needs "az", including "A" → "Az".
      const article = new RegExp(`\\ba(\\s+)${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, "giu");
      restored = restored.replace(article, (match) => match.replace(/^a/i, (found) => (found === "A" ? "Az" : "az")));
      continue;
    }
    // Hungarian uses "az" only before a vowel. A consonant placeholder makes
    // Google pick "az", which is wrong once the brand is restored.
    const article = new RegExp(`\\baz(\\s+)${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, "giu");
    restored = restored.replace(article, (match) => match.replace(/^az/i, (found) => (found === "Az" || found === "AZ" ? "A" : "a")));
  }
  return restored;
}
