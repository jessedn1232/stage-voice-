import { DEFAULT_GLOSSARY, normalizeGlossary } from "@shared/glossary";

const KEY = "stagevoice.glossary";

export function loadGlossary(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [...DEFAULT_GLOSSARY];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_GLOSSARY];
    return normalizeGlossary(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return [...DEFAULT_GLOSSARY];
  }
}

export function saveGlossary(terms: readonly string[]): string[] {
  const next = normalizeGlossary([...terms]);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  return next;
}
