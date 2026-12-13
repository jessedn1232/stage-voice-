export const LANGS = [
  { code: "en", label: "English", tag: "en-US" },
  { code: "hu", label: "Hungarian", tag: "hu-HU" },
  { code: "es", label: "Spanish", tag: "es-ES" },
  { code: "fr", label: "French", tag: "fr-FR" },
  { code: "de", label: "German", tag: "de-DE" },
  { code: "ro", label: "Romanian", tag: "ro-RO" },
] as const;

export type LangCode = (typeof LANGS)[number]["code"];

export function isLangCode(value: unknown): value is LangCode {
  return typeof value === "string" && LANGS.some((lang) => lang.code === value);
}

export function langLabel(code: LangCode): string {
  return LANGS.find((lang) => lang.code === code)?.label ?? code;
}

export function speechTag(code: LangCode): string {
  return LANGS.find((lang) => lang.code === code)?.tag ?? "en-US";
}

export function flipPair(source: LangCode, target: LangCode): [LangCode, LangCode] {
  return [target, source];
}

/** Keep the two sides of a pair different when a selector changes. */
export function coercePair(source: LangCode, target: LangCode, changed: "source" | "target"): [LangCode, LangCode] {
  if (source !== target) return [source, target];
  const other = LANGS.find((lang) => lang.code !== source)?.code ?? "hu";
  return changed === "source" ? [source, other] : [other, target];
}
