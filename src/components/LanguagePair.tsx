import { LANGS, coercePair, langNative, languageSelectLabel, speechTag, type LangCode } from "@shared/languages";

function NativeCaption({ code }: { code: LangCode }) {
  const native = langNative(code);
  const same = LANGS.some((lang) => lang.code === code && lang.native.toLowerCase() === lang.label.toLowerCase());
  return (
    <span className="lang-native" lang={speechTag(code)}>
      {same ? "\u00a0" : native}
    </span>
  );
}

export function LanguagePair({
  source,
  target,
  onChange,
  id = "pair",
}: {
  source: LangCode;
  target: LangCode;
  onChange: (source: LangCode, target: LangCode) => void;
  id?: string;
}) {
  return (
    <div className="lang-field">
      <div className="lang-pair">
        <label>
        <span>Spoken</span>
        <select
          aria-label="Spoken language"
          id={`${id}-source`}
          data-testid={`${id}-spoken`}
          value={source}
          onChange={(event) => {
            const next = event.target.value as LangCode;
            const [spoken, heard] = coercePair(next, target, "source");
            onChange(spoken, heard);
          }}
        >
          {LANGS.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {languageSelectLabel(lang.code)}
            </option>
          ))}
        </select>
        <NativeCaption code={source} />
        </label>
        <button
        type="button"
        className="flip"
        data-testid="flip-direction"
        aria-label="Flip translation direction"
        onClick={() => onChange(target, source)}
      >
        <svg viewBox="0 0 24 24" aria-hidden>
          <path
            d="M7 7h11M15 4l3 3-3 3M17 17H6M9 14l-3 3 3 3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        </button>
        <label>
        <span>Heard</span>
        <select
          aria-label="Heard language"
          id={`${id}-target`}
          data-testid={`${id}-heard`}
          value={target}
          onChange={(event) => {
            const next = event.target.value as LangCode;
            const [spoken, heard] = coercePair(source, next, "target");
            onChange(spoken, heard);
          }}
        >
          {LANGS.map((lang) => (
            <option key={lang.code} value={lang.code}>
              {languageSelectLabel(lang.code)}
            </option>
          ))}
        </select>
        <NativeCaption code={target} />
        </label>
      </div>
    </div>
  );
}
