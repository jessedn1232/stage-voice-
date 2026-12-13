export const LANGS = [
  { code: "en", label: "English", tag: "en-US", flag: "🇺🇸", short: "EN" },
  { code: "hu", label: "Hungarian", tag: "hu-HU", flag: "🇭🇺", short: "HU" },
  { code: "fr", label: "French", tag: "fr-FR", flag: "🇫🇷", short: "FR" },
  { code: "es", label: "Spanish", tag: "es-ES", flag: "🇪🇸", short: "ES" },
  { code: "de", label: "German", tag: "de-DE", flag: "🇩🇪", short: "DE" },
  { code: "ro", label: "Romanian", tag: "ro-RO", flag: "🇷🇴", short: "RO" },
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

/** Flag plus name, used by every language selector. */
export function languageOptionLabel(code: LangCode): string {
  const lang = LANGS.find((item) => item.code === code);
  return lang ? `${lang.flag} ${lang.label}` : code;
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
