import { useState } from "react";
import { LANGS, langDir, langNative, type LangCode } from "@shared/languages";
import { listenerStatusNote } from "@shared/listener";
import type { VoiceGender } from "@shared/voices";

export function HearLanguage({
  value,
  roomDefault,
  sourceLang,
  onChange,
  voice = "female",
  onVoice,
}: {
  value: LangCode;
  roomDefault?: LangCode;
  sourceLang?: LangCode;
  onChange: (lang: LangCode) => void;
  voice?: VoiceGender;
  onVoice?: (voice: VoiceGender) => void;
}) {
  const [query, setQuery] = useState("");
  const sameAsSpeaker = sourceLang != null && sourceLang === value;
  const note = sourceLang
    ? listenerStatusNote(sourceLang, value)
    : `You hear only the translated voice in ${langNative(value)}. Never the original.`;
  const needle = query.trim().toLowerCase();
  const visible = LANGS.filter((lang) => {
    if (!needle) return true;
    return (
      lang.native.toLowerCase().includes(needle) ||
      lang.label.toLowerCase().includes(needle) ||
      lang.code.includes(needle) ||
      lang.short.toLowerCase().includes(needle)
    );
  });

  return (
    <section className="hear-picker" aria-labelledby="hear-heading">
      <h2 id="hear-heading">Hear in my language</h2>
      <p className="hear-current">
        Hearing <strong data-testid="hear-language">{langNative(value)}</strong>
      </p>
      <label className="hear-search">
        <span className="sr-only">Search languages</span>
        <input
          data-testid="hear-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search languages"
          aria-label="Search languages"
          autoComplete="off"
        />
      </label>
      <div className="hear-scroll">
        <div className="hear-row" role="radiogroup" aria-label="Language you hear">
          {visible.map((lang) => {
            const selected = lang.code === value;
            return (
              <button
                key={lang.code}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${lang.native}, ${lang.label}`}
                data-testid={`hear-${lang.code}`}
                dir={langDir(lang.code)}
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
        {visible.length === 0 ? <p className="pair-note">No language matches that search.</p> : null}
      </div>
      {onVoice ? (
        <div className="hear-row voice-gender" role="radiogroup" aria-label="Voice">
          <button
            type="button"
            role="radio"
            aria-checked={voice !== "male"}
            data-testid="voice-female"
            className={voice !== "male" ? "hear on" : "hear"}
            onClick={() => onVoice("female")}
          >
            Female
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={voice === "male"}
            data-testid="voice-male"
            className={voice === "male" ? "hear on" : "hear"}
            onClick={() => onVoice("male")}
          >
            Male
          </button>
        </div>
      ) : null}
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
