export const LANGS = [
  { code: "en", label: "English", native: "English", tag: "en-US", flag: "🇺🇸", short: "EN" },
  { code: "hu", label: "Hungarian", native: "Magyar", tag: "hu-HU", flag: "🇭🇺", short: "HU" },
  { code: "fr", label: "French", native: "Français", tag: "fr-FR", flag: "🇫🇷", short: "FR" },
  { code: "es", label: "Spanish", native: "Español", tag: "es-ES", flag: "🇪🇸", short: "ES" },
  { code: "de", label: "German", native: "Deutsch", tag: "de-DE", flag: "🇩🇪", short: "DE" },
  { code: "ro", label: "Romanian", native: "Română", tag: "ro-RO", flag: "🇷🇴", short: "RO" },
  { code: "it", label: "Italian", native: "Italiano", tag: "it-IT", flag: "🇮🇹", short: "IT" },
  { code: "pt", label: "Portuguese", native: "Português", tag: "pt-BR", flag: "🇧🇷", short: "PT" },
  { code: "pl", label: "Polish", native: "Polski", tag: "pl-PL", flag: "🇵🇱", short: "PL" },
  { code: "uk", label: "Ukrainian", native: "Українська", tag: "uk-UA", flag: "🇺🇦", short: "UK" },
  { code: "zh", label: "Chinese", native: "中文", tag: "zh-CN", flag: "🇨🇳", short: "ZH" },
  { code: "ru", label: "Russian", native: "Русский", tag: "ru-RU", flag: "🇷🇺", short: "RU" },
  { code: "ja", label: "Japanese", native: "日本語", tag: "ja-JP", flag: "🇯🇵", short: "JA" },
  { code: "ko", label: "Korean", native: "한국어", tag: "ko-KR", flag: "🇰🇷", short: "KO" },
  { code: "ar", label: "Arabic", native: "العربية", tag: "ar-SA", flag: "🇸🇦", short: "AR" },
  { code: "vi", label: "Vietnamese", native: "Tiếng Việt", tag: "vi-VN", flag: "🇻🇳", short: "VI" },
] as const;

export type LangCode = (typeof LANGS)[number]["code"];

export function isLangCode(value: unknown): value is LangCode {
  return typeof value === "string" && LANGS.some((lang) => lang.code === value);
}

export function langLabel(code: LangCode): string {
  return LANGS.find((lang) => lang.code === code)?.label ?? code;
}

/** Name written in that language, used by the listener's own picker. */
export function langNative(code: LangCode): string {
  return LANGS.find((lang) => lang.code === code)?.native ?? code;
}

export function speechTag(code: LangCode): string {
  return LANGS.find((lang) => lang.code === code)?.tag ?? "en-US";
}

/** Flag plus name, used where there is room for the native name too. */
export function languageOptionLabel(code: LangCode): string {
  const lang = LANGS.find((item) => item.code === code);
  if (!lang) return code;
  if (lang.native.toLowerCase() === lang.label.toLowerCase()) return `${lang.flag} ${lang.label}`;
  return `${lang.flag} ${lang.label} · ${lang.native}`;
}

/**
 * Closed `<select>` label. Flag and English name only, so the control does not
 * clip the native name (for example "Magyar") on a phone or a narrow column.
 * The native name is shown beside the control instead.
 */
export function languageSelectLabel(code: LangCode): string {
  const lang = LANGS.find((item) => item.code === code);
  if (!lang) return code;
  return `${lang.flag} ${lang.label}`;
}

/** Arabic is displayed right to left. Every other supported language is left to right. */
export function langDir(code: LangCode): "rtl" | "ltr" {
  return code === "ar" ? "rtl" : "ltr";
}

/**
 * Code sent to Google Translate and MyMemory.
 * Portuguese is Brazilian and Chinese is Mandarin.
 */
export function translateCode(code: LangCode): string {
  if (code === "zh") return "zh-CN";
  if (code === "pt") return "pt-BR";
  return code;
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
