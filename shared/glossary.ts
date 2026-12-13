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

function startsWithVowel(term: string): boolean {
  return /^[aáeéiíoóöőuúüű]/i.test(term.trim());
}

export function restoreTerms(text: string, tokens: readonly GlossaryToken[]): string {
  let restored = text;
  for (const { token, term } of tokens) {
    // Translators sometimes glue a suffix onto the placeholder ("ZGLOSSARY0Z-et").
    const pattern = new RegExp(`${escapeRegExp(token)}(?:-[\\p{L}]{1,16})?`, "giu");
    restored = restored.replace(pattern, term);
    if (startsWithVowel(term)) continue;
    // Hungarian uses "az" only before a vowel. A consonant placeholder makes
    // Google pick "az", which is wrong once the brand is restored.
    const article = new RegExp(`\\baz(\\s+)${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, "giu");
    restored = restored.replace(article, (match) => match.replace(/^az/i, (found) => (found === "Az" || found === "AZ" ? "A" : "a")));
  }
  return restored;
}
