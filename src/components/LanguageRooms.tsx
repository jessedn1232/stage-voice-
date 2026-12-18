import { LANGS, langDir, langLabel, langNative, speechTag, type LangCode } from "@shared/languages";
import { ZOOM_MUTE_CUE, languageRoomSummary, type LanguageRoomCount } from "@shared/languageRooms";
import { roomShare } from "../lib/share";
import { ShareButton } from "./ShareButton";

export function LanguageLobby({
  code,
  languages,
  active,
  onPick,
  compact = false,
  showCue = true,
}: {
  code: string;
  languages: readonly LangCode[];
  active?: LangCode | null;
  onPick: (lang: LangCode) => void;
  compact?: boolean;
  showCue?: boolean;
}) {
  const Title = compact ? "h2" : "h1";
  return (
    <section className={compact ? "language-lobby is-compact" : "language-lobby"} data-testid="language-lobby" aria-labelledby="lobby-title">
      {compact ? null : <p className="eyebrow">Language rooms</p>}
      <Title id="lobby-title">{compact ? "Switch language room" : "Choose your language room"}</Title>
      {compact ? null : (
        <div className="listen-room">
          <p className="lede">
            Room <strong data-testid="room-code">{code}</strong>. Tap a room for live AI voice and captions.
          </p>
          <ShareButton
            iconOnly
            variant="ghost"
            label="Share join link"
            testId="share-room"
            payload={() => roomShare(window.location.origin, code)}
          />
        </div>
      )}
      {showCue ? (
        <p className="zoom-cue" data-testid="zoom-cue">
          {ZOOM_MUTE_CUE}
        </p>
      ) : null}
      <div className="room-grid" role="group" aria-label="Language rooms">
        {languages.map((langCode) => {
          const lang = LANGS.find((item) => item.code === langCode);
          if (!lang) return null;
          const selected = active === lang.code;
          return (
            <button
              key={lang.code}
              type="button"
              className={selected ? "room-card on" : "room-card"}
              data-testid={`room-${lang.code}`}
              aria-pressed={selected}
              aria-label={`${lang.label}, ${lang.native}`}
              onClick={() => onPick(lang.code)}
            >
              <span className="room-flag" aria-hidden="true">
                {lang.flag}
              </span>
              <span className="room-card-copy">
                <span className="room-card-label">{lang.label}</span>
                <span className="room-card-native" lang={speechTag(lang.code)} dir={langDir(lang.code)}>
                  {lang.native}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function LanguageRoomField({
  source,
  target,
  selected,
  onToggle,
}: {
  source: LangCode;
  target: LangCode;
  selected: readonly LangCode[];
  onToggle: (lang: LangCode) => void;
}) {
  return (
    <details className="language-rooms" data-testid="language-rooms">
      <summary>
        <span>Language rooms</span>
        <span className="language-rooms-summary" data-testid="language-room-summary">
          {languageRoomSummary(selected)}
        </span>
      </summary>
      <p className="pair-note">The lobby and the Zoom chat offer these rooms. Spoken and heard languages stay on.</p>
      <div className="room-picks" role="group" aria-label="Language rooms to offer">
        {LANGS.map((lang) => {
          const on = selected.includes(lang.code);
          const locked = lang.code === source || lang.code === target;
          return (
            <button
              key={lang.code}
              type="button"
              className={on ? "room-offer on" : "room-offer"}
              data-testid={`offer-${lang.code}`}
              aria-pressed={on}
              disabled={locked}
              onClick={() => onToggle(lang.code)}
            >
              <span className="room-offer-label">
                {lang.flag} {lang.label}
              </span>
              <span className="room-offer-native">{lang.native}</span>
            </button>
          );
        })}
      </div>
    </details>
  );
}

export function LanguageRoomCounts({ rows }: { rows: readonly LanguageRoomCount[] }) {
  if (rows.length === 0) {
    return (
      <p className="lang-tally" data-testid="listener-languages">
        Languages appear as people join
      </p>
    );
  }
  return (
    <ul className="room-counts" data-testid="listener-languages" aria-label="Listeners by language room" aria-live="polite">
      {rows.map((row) => (
        <li key={row.lang} data-testid={`lang-count-${row.lang}`}>
          <span className="room-count-name">
            <span className="room-count-label">
              {LANGS.find((lang) => lang.code === row.lang)?.flag} {langLabel(row.lang)}
            </span>
            <span className="room-count-native">{langNative(row.lang)}</span>
          </span>
          <strong>{row.count}</strong>
        </li>
      ))}
    </ul>
  );
}
