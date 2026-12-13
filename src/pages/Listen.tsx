import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { langLabel } from "@shared/languages";
import { normalizeRoomCode } from "@shared/rooms";
import type { WireSegment } from "@shared/wire";
import { VoiceControls } from "../components/VoiceControls";
import { useRoom } from "../hooks/useRoom";
import { useSpeaker } from "../hooks/useSpeaker";
import { unlockAudioSync, type SpokenLine } from "../lib/speaker";

function toLine(segment: WireSegment): SpokenLine {
  return {
    id: segment.id,
    text: segment.translatedText,
    lang: segment.targetLang,
    audioUrl: segment.audioUrl,
  };
}

export function ListenPage() {
  const params = useParams();
  const navigate = useNavigate();
  const code = params.code ? normalizeRoomCode(params.code) : null;
  const [entry, setEntry] = useState("");
  const [missing, setMissing] = useState(false);
  const { room, connected, status } = useRoom(missing ? null : code, "listener");
  const speaker = useSpeaker();
  const { unlocked, enabled, enqueue, setEnabled, unlock } = speaker;
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (!code) return;
    let cancel = false;
    fetch(`/api/rooms/${code}`)
      .then((response) => {
        if (!cancel && response.status === 404) setMissing(true);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [code]);

  useEffect(() => {
    if (!unlocked || !room) return;
    for (const segment of room.segments) {
      if (seen.current.has(segment.id)) continue;
      seen.current.add(segment.id);
      if (enabled) enqueue(toLine(segment));
    }
  }, [room, unlocked, enabled, enqueue]);

  if (!code) {
    return (
      <section className="empty-studio">
        <p className="eyebrow">Headphones</p>
        <h1>Join the room</h1>
        <p className="lede">Enter the code from the stage, the slide, or the Zoom chat.</p>
        <form
          className="join-form wide"
          onSubmit={(event) => {
            event.preventDefault();
            const next = normalizeRoomCode(entry);
            if (/^[A-HJ-NP-Z2-9]{6}$/.test(next)) navigate(`/listen/${next}`);
          }}
        >
          <input
            data-testid="join-code"
            value={entry}
            onChange={(event) => setEntry(event.target.value.toUpperCase())}
            placeholder="Room code"
            aria-label="Room code"
            maxLength={6}
            autoCapitalize="characters"
          />
          <button className="btn amber" type="submit">
            Listen
          </button>
        </form>
      </section>
    );
  }

  if (missing) {
    return (
      <section className="empty-studio">
        <h1>This room is not active</h1>
        <p className="lede">Check the code on the slide and try again.</p>
        <button type="button" className="btn ghost" onClick={() => navigate("/listen")}>
          Enter another code
        </button>
      </section>
    );
  }

  const segments = room?.segments ?? [];
  const current = segments[segments.length - 1];
  const earlier = segments.slice(0, -1).reverse();

  function arm(captionsOnly: boolean) {
    unlockAudioSync();
    const keep = captionsOnly ? [] : segments.slice(-1);
    const keepIds = new Set(keep.map((segment) => segment.id));
    for (const segment of segments) {
      if (!keepIds.has(segment.id)) seen.current.add(segment.id);
    }
    if (captionsOnly) setEnabled(false);
    void unlock();
  }

  return (
    <div className="listen">
      <div className="listen-meta">
        <p>
          Room <strong data-testid="room-code">{code}</strong>
        </p>
        <p>
          {room ? `${langLabel(room.sourceLang)} → ${langLabel(room.targetLang)}` : status === "reconnecting" ? "Reconnecting" : "Connecting"}
          <span className={connected ? "dot on" : "dot"} />
        </p>
      </div>

      <article className="now-card" aria-live="polite">
        {room?.paused ? <p className="banner">The presenter paused.</p> : null}
        {current ? (
          <>
            <p className="now-kicker">Now</p>
            <h1 data-testid="current-translation">{current.translatedText}</h1>
            <p className="now-source" data-testid="current-source">
              {current.sourceText}
            </p>
          </>
        ) : (
          <>
            <p className="now-kicker">Waiting</p>
            <h1>Put on your headphones.</h1>
            <p className="now-source">The next line from the stage will show up here.</p>
          </>
        )}
      </article>

      {!unlocked ? (
        <div className="unlock">
          <button type="button" className="btn amber xl block" data-testid="listen-start" onClick={() => arm(false)}>
            Tap to Start Headphone Audio
          </button>
          <button type="button" className="textish" data-testid="captions-only" onClick={() => arm(true)}>
            Captions only
          </button>
        </div>
      ) : (
        <VoiceControls enabled={enabled} rate={speaker.rate} onEnabled={setEnabled} onRate={speaker.setRate} />
      )}

      {earlier.length > 0 ? (
        <section className="history">
          <h2>Earlier</h2>
          <ol>
            {earlier.map((segment) => (
              <li key={segment.id} className={speaker.speakingId === segment.id ? "speaking" : ""}>
                <div>
                  <p>{segment.translatedText}</p>
                  <small>{segment.sourceText}</small>
                </div>
                <button
                  type="button"
                  data-testid="replay"
                  onClick={() => {
                    unlockAudioSync();
                    speaker.replay(toLine(segment));
                  }}
                >
                  Replay
                </button>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {current && speaker.unlocked ? (
        <button
          type="button"
          className="btn ghost replay-current"
          data-testid="replay"
          onClick={() => {
            unlockAudioSync();
            speaker.replay(toLine(current));
          }}
        >
          {speaker.speakingId === current.id ? "Playing" : "Replay this line"}
        </button>
      ) : null}

      {speaker.playbackError ? (
        <p className="hint" data-testid="audio-note">
          {speaker.playbackError}
        </p>
      ) : null}
    </div>
  );
}
