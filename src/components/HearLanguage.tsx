import { LANGS, langNative, type LangCode } from "@shared/languages";
import { listenerStatusNote } from "@shared/listener";

export function HearLanguage({
  value,
  roomDefault,
  sourceLang,
  onChange,
}: {
  value: LangCode;
  roomDefault?: LangCode;
  sourceLang?: LangCode;
  onChange: (lang: LangCode) => void;
}) {
  const sameAsSpeaker = sourceLang != null && sourceLang === value;
  const note = sourceLang
    ? listenerStatusNote(sourceLang, value)
    : `You hear only the translated voice in ${langNative(value)}. Never the original.`;

  return (
    <section className="hear-picker" aria-labelledby="hear-heading">
      <h2 id="hear-heading">Hear in my language</h2>
      <p className="hear-current">
        Hearing <strong data-testid="hear-language">{langNative(value)}</strong>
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
              aria-label={`${lang.native}, ${lang.label}`}
              data-testid={`hear-${lang.code}`}
              className={selected ? "hear on" : "hear"}
              onClick={() => onChange(lang.code)}
            >
              <span className="hear-flag" aria-hidden="true">
                {lang.flag}
              </span>
              <span className="hear-name">{lang.native}</span>
            </button>
          );
        })}
      </div>
      <p className={sameAsSpeaker ? "hear-source-note" : "hear-status"} data-testid="hear-note">
        {note}
      </p>
      {roomDefault && roomDefault !== value && !sameAsSpeaker ? (
        <p className="pair-note">
          The room is broadcasting {langNative(roomDefault)}. Your headphones stay on {langNative(value)}.
        </p>
      ) : null}
    </section>
  );
}
