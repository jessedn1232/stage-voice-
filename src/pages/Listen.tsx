import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { defaultLanguageRooms, languageFromLocation, ZOOM_MUTE_CUE } from "@shared/languageRooms";
import { isLangCode, langDir, langLabel, langNative, speechTag, type LangCode } from "@shared/languages";
import { planListenerLine } from "@shared/listener";
import { isCustomRoomCode, isRoomCode, normalizeRoomCode } from "@shared/rooms";
import type { VoiceEngine } from "@shared/engines";
import type { VoiceGender } from "@shared/voices";
import type { WireSegment } from "@shared/wire";
import { api } from "../api";
import { AskQuestion } from "../components/AskQuestion";
import { HearLanguage } from "../components/HearLanguage";
import { LanguageLobby } from "../components/LanguageRooms";
import { ShareButton } from "../components/ShareButton";
import { TranscriptDownload } from "../components/TranscriptDownload";
import { VoiceControls } from "../components/VoiceControls";
import { VolumeControl } from "../components/VolumeControl";
import { useRoom } from "../hooks/useRoom";
import { useSpeaker } from "../hooks/useSpeaker";
import { volumeSliderAvailable } from "../lib/playbackLevel";
import { roomShare } from "../lib/share";
import { unlockAudioSync, type SpokenLine } from "../lib/speaker";

const HEAR_KEY = "stagevoice.hear";
const VOICE_KEY = "stagevoice.voice";

interface HeardPayload {
  text: string;
  lang: LangCode;
  audioUrl: string | null;
  voiceEngine: VoiceEngine;
}

function storedVoice(): VoiceGender {
  try {
    return localStorage.getItem(VOICE_KEY) === "male" ? "male" : "female";
  } catch {
    return "female";
  }
}

function readVolumeSlider(): boolean {
  if (typeof navigator === "undefined") return true;
  const hasAudioContext = typeof window !== "undefined" && Boolean(window.AudioContext || window.webkitAudioContext);
  return volumeSliderAvailable({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    hasAudioContext,
  });
}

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
  const location = useLocation();
  const code = params.code ? normalizeRoomCode(params.code) : null;
  const explicit = languageFromLocation(location.pathname, location.search);
  const [entry, setEntry] = useState("");
  const custom = Boolean(code && isCustomRoomCode(code));
  const [phase, setPhase] = useState<"checking" | "live" | "waiting" | "missing">(
    code ? (custom ? "checking" : "live") : "missing",
  );
  const [trackedCode, setTrackedCode] = useState(code);
  if (trackedCode !== code) {
    setTrackedCode(code);
    setPhase(code ? (isCustomRoomCode(code) ? "checking" : "live") : "missing");
  }
  const [activeLang, setActiveLang] = useState<LangCode | null>(explicit);
  const [trackedExplicit, setTrackedExplicit] = useState(explicit);
  const [picking, setPicking] = useState(false);
  const [voice, setVoice] = useState<VoiceGender>(storedVoice);
  if (trackedExplicit !== explicit) {
    setTrackedExplicit(explicit);
    setActiveLang(explicit);
    setPicking(false);
  }
  const [showVolume] = useState(readVolumeSlider);
  const [renderedAt, setRenderedAt] = useState(0);
  const [hearError, setHearError] = useState("");
  const { room, connected, status } = useRoom(phase === "live" ? code : null, "listener", activeLang);
  const speaker = useSpeaker();
  const { unlocked, enabled, enqueue, setEnabled, unlock } = speaker;
  const hearLang = activeLang ?? room?.targetLang ?? "hu";
  const offered =
    room?.languageRooms && room.languageRooms.length > 0
      ? room.languageRooms
      : defaultLanguageRooms(room?.sourceLang ?? "en", room?.targetLang ?? "hu");
  const segmentKey = (room?.segments ?? []).map((segment) => segment.id).join(",");
  const glossaryKey = (room?.glossary ?? []).join("\n");
  const seen = useRef(new Set<string>());
  const lines = useRef(new Map<string, SpokenLine>());
  const generation = useRef(0);
  const glossarySeen = useRef(glossaryKey);
  const roomRef = useRef(room);
  roomRef.current = room;

  useEffect(() => {
    if (!activeLang) return;
    try {
      localStorage.setItem(HEAR_KEY, activeLang);
    } catch {
      /* private mode */
    }
  }, [activeLang]);

  useEffect(() => {
    if (!code || phase === "missing") return;
    if (phase === "live" && custom) return;
    let stop = false;
    async function check() {
      try {
        const response = await fetch(`/api/rooms/${encodeURIComponent(code!)}`);
        if (stop) return;
        if (response.ok) {
          setPhase("live");
          return;
        }
        setPhase(custom ? "waiting" : "missing");
      } catch {
        if (!stop) setPhase(custom ? "waiting" : "missing");
      }
    }
    void check();
    if (!custom) {
      return () => {
        stop = true;
      };
    }
    const timer = window.setInterval(() => void check(), 2000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [code, phase, custom]);

  useEffect(() => {
    if (!activeLang) return;
    const current = roomRef.current;
    if (!current) return;
    if (glossarySeen.current !== glossaryKey) {
      glossarySeen.current = glossaryKey;
      lines.current.clear();
    }
    const lang = activeLang;
    const keyFor = (id: string) => `${id}:${lang}:${voice}`;
    let seeded = false;
    for (const segment of current.segments) {
      const key = keyFor(segment.id);
      if (lines.current.has(key)) continue;
      const plan = planListenerLine(segment, lang, voice);
      if (plan.action !== "use") continue;
      lines.current.set(key, { id: segment.id, text: plan.text, lang, audioUrl: plan.audioUrl });
      seeded = true;
    }
    if (seeded) setRenderedAt((value) => value + 1);

    const missingLines = current.segments.filter((segment) => !lines.current.has(keyFor(segment.id)));
    if (missingLines.length === 0) return;
    const gen = ++generation.current;
    let cancel = false;
    void (async () => {
      for (const segment of [...missingLines].reverse()) {
        if (cancel || gen !== generation.current) return;
        const plan = planListenerLine(segment, lang, voice);
        if (plan.action !== "render") continue;
        const key = keyFor(segment.id);
        try {
          const heard = await api<HeardPayload>("/api/hear", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: plan.text,
              sourceLang: plan.sourceLang,
              targetLang: plan.targetLang,
              glossary: current.glossary,
              voice,
            }),
          });
          if (cancel || gen !== generation.current) return;
          lines.current.set(key, { id: segment.id, text: heard.text, lang: heard.lang, audioUrl: heard.audioUrl });
          setHearError("");
        } catch (cause) {
          if (cancel || gen !== generation.current) return;
          lines.current.set(key, toLine(segment));
          setHearError(cause instanceof Error ? cause.message : "Could not switch language for that line.");
        }
        setRenderedAt((value) => value + 1);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [segmentKey, glossaryKey, activeLang, room?.targetLang, voice]);

  useEffect(() => {
    const current = roomRef.current;
    if (!activeLang || !unlocked || !enabled || !current) return;
    const lang = activeLang;
    for (const segment of current.segments) {
      if (seen.current.has(segment.id)) continue;
      const line = lines.current.get(`${segment.id}:${lang}:${voice}`);
      if (!line) break;
      seen.current.add(segment.id);
      enqueue(line);
    }
  }, [segmentKey, unlocked, enabled, enqueue, activeLang, room?.targetLang, renderedAt, voice]);

  function choose(lang: LangCode) {
    setActiveLang(lang);
    setPicking(false);
    setHearError("");
  }

  function enter(lang: LangCode) {
    choose(lang);
    if (!code) return;
    if (isLangCode(params.lang)) navigate(`/listen/${code}/${lang}`, { replace: true });
    else navigate(`/listen/${code}?lang=${lang}`, { replace: true });
  }

  function chooseVoice(next: VoiceGender) {
    setVoice(next);
    try {
      localStorage.setItem(VOICE_KEY, next);
    } catch {
      /* private mode */
    }
  }

  function caption(segment: WireSegment): { text: string; ready: boolean; line: SpokenLine } {
    const cached = lines.current.get(`${segment.id}:${hearLang}:${voice}`);
    if (cached) return { text: cached.text, ready: true, line: cached };
    const sameLanguage = segment.targetLang === hearLang;
    return {
      text: segment.translatedText,
      ready: sameLanguage,
      line: sameLanguage && voice === "female" ? toLine(segment) : { ...toLine(segment), audioUrl: null },
    };
  }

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
            if (isRoomCode(next)) navigate(`/listen/${next}`);
          }}
        >
          <input
            data-testid="join-code"
            value={entry}
            onChange={(event) => setEntry(event.target.value)}
            placeholder="Room code or vital-team"
            aria-label="Room code"
            maxLength={32}
            autoCapitalize="none"
          />
          <button className="btn primary" type="submit">
            Listen <span className="arrow" aria-hidden="true">→</span>
          </button>
        </form>
      </section>
    );
  }

  if (phase === "waiting") {
    return (
      <section className="empty-studio" data-testid="waiting-for-host">
        <p className="eyebrow">Headphones</p>
        <h1>Waiting for the host to start</h1>
        <p className="lede">
          Room <strong>{code}</strong> is saved. This page connects on its own when the host opens it.
        </p>
      </section>
    );
  }

  if (phase === "checking") {
    return (
      <section className="empty-studio">
        <h1>Connecting…</h1>
      </section>
    );
  }

  if (phase === "missing") {
    return (
      <section className="empty-studio">
        <h1>This room is not active</h1>
        <p className="lede">Check the code on the slide and try again.</p>
        <button type="button" className="btn ghost" onClick={() => navigate("/listen")}>
          Enter Another Code
        </button>
      </section>
    );
  }

  if (!activeLang) {
    return <LanguageLobby code={code} languages={offered} onPick={enter} />;
  }

  const segments = room?.segments ?? [];
  const current = segments[segments.length - 1];
  const earlier = segments.slice(0, -1).reverse();
  const currentCaption = current ? caption(current) : null;
  void renderedAt;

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
    <div className="listen" data-testid="listen-view">
      <p className="zoom-cue" data-testid="zoom-cue">
        {ZOOM_MUTE_CUE}
      </p>
      <div className="room-switch">
        <p>
          Language room <strong data-testid="active-language-room">{langNative(hearLang)}</strong>
        </p>
        <button type="button" className="btn ghost" data-testid="switch-language-room" aria-expanded={picking} onClick={() => setPicking((open) => !open)}>
          {picking ? "Close rooms" : "Switch language room"}
        </button>
      </div>
      {picking ? <LanguageLobby compact showCue={false} code={code} languages={offered} active={hearLang} onPick={enter} /> : null}
      <div className="listen-meta">
        <div className="listen-room">
          <p>
            Room <strong data-testid="room-code">{code}</strong>
          </p>
          <ShareButton
            iconOnly
            variant="ghost"
            label="Share join link"
            testId="share-room"
            payload={() => roomShare(window.location.origin, code)}
          />
        </div>
        <p>
          {room ? `${langLabel(room.sourceLang)} → ${langLabel(hearLang)}` : status === "reconnecting" ? "Reconnecting" : "Connecting"}
          <span className={connected ? "dot on" : "dot"} />
        </p>
      </div>

      {room ? (
        <HearLanguage
          value={hearLang}
          roomDefault={room.targetLang}
          sourceLang={room.sourceLang}
          onChange={enter}
          voice={voice}
          onVoice={chooseVoice}
        />
      ) : null}

      <VolumeControl
        volume={speaker.volume}
        muted={speaker.muted}
        showSlider={showVolume}
        onVolume={speaker.setVolume}
        onMuted={speaker.setMuted}
      />

      <article className="now-card" aria-live="polite">
        {room?.paused ? (
          <p className="banner" data-testid="broadcast-paused">
            Paused
          </p>
        ) : null}
        {current && currentCaption ? (
          <>
            <p className="now-kicker">{currentCaption.ready ? "Now" : `Translating to ${langLabel(hearLang)}`}</p>
            <h1 data-testid="current-translation" dir={langDir(hearLang)} lang={speechTag(hearLang)}>
              {currentCaption.text}
            </h1>
            <p className="now-source" data-testid="current-source" dir={langDir(current.sourceLang)} lang={speechTag(current.sourceLang)}>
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
          <button type="button" className="btn primary xl block" data-testid="listen-start" onClick={() => arm(false)}>
            Tap to Start Headphone Audio <span className="arrow" aria-hidden="true">→</span>
          </button>
          <button type="button" className="textish" data-testid="captions-only" onClick={() => arm(true)}>
            Captions Only
          </button>
        </div>
      ) : (
        <VoiceControls enabled={enabled} rate={speaker.rate} onEnabled={setEnabled} onRate={speaker.setRate} />
      )}

      {earlier.length > 0 ? (
        <section className="history">
          <h2>Earlier</h2>
          <ol>
            {earlier.map((segment) => {
              const line = caption(segment);
              return (
                <li key={segment.id} className={speaker.speakingId === segment.id ? "speaking" : ""}>
                  <div>
                    <p dir={langDir(hearLang)} lang={speechTag(hearLang)}>
                      {line.text}
                    </p>
                    <small dir={langDir(segment.sourceLang)} lang={speechTag(segment.sourceLang)}>
                      {segment.sourceText}
                    </small>
                  </div>
                  <button
                    type="button"
                    data-testid="replay"
                    onClick={() => {
                      unlockAudioSync();
                      speaker.replay(line.line);
                    }}
                  >
                    Replay
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {current && currentCaption && speaker.unlocked ? (
        <button
          type="button"
          className="btn ghost replay-current"
          data-testid="replay"
          onClick={() => {
            unlockAudioSync();
            speaker.replay(currentCaption.line);
          }}
        >
          {speaker.speakingId === current.id ? "Playing" : "Replay This Line"}
        </button>
      ) : null}

      {room ? <AskQuestion code={code} lang={hearLang} /> : null}
      <TranscriptDownload code={code} />

      {hearError ? <p className="hint">{hearError}</p> : null}
      {speaker.playbackError ? (
        <p className="hint" data-testid="audio-note">
          {speaker.playbackError}
        </p>
      ) : null}
    </div>
  );
}
