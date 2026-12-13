import { LANGS, langLabel, type LangCode } from "@shared/languages";

export function HearLanguage({
  value,
  roomDefault,
  onChange,
}: {
  value: LangCode;
  roomDefault?: LangCode;
  onChange: (lang: LangCode) => void;
}) {
  return (
    <div className="hear-picker">
      <p>
        Hear in <strong data-testid="hear-language">{langLabel(value)}</strong>
      </p>
      <div className="hear-row" role="radiogroup" aria-label="Language you hear">
        {LANGS.map((lang) => {
          const selected = lang.code === value;
          return (
            <button
              key={lang.code}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${lang.label}, ${lang.tag}`}
              data-testid={`hear-${lang.code}`}
              className={selected ? "hear on" : "hear"}
              onClick={() => onChange(lang.code)}
            >
              <span className="hear-flag" aria-hidden>
                {lang.flag}
              </span>
              <span className="hear-code">{lang.short}</span>
            </button>
          );
        })}
      </div>
      {roomDefault && roomDefault !== value ? (
        <p className="pair-note">The room default is {langLabel(roomDefault)}. Your headphones stay on {langLabel(value)}.</p>
      ) : null}
    </div>
  );
}
