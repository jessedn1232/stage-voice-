import { LANGS, coercePair, languageOptionLabel, type LangCode } from "@shared/languages";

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
              {languageOptionLabel(lang.code)}
            </option>
          ))}
        </select>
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
              {languageOptionLabel(lang.code)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
