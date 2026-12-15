import { useEffect, useRef, useState } from "react";
import { langDir, langLabel, speechTag, type LangCode } from "@shared/languages";
import { demoPhrase } from "@shared/phrasebook";
import { openSpeechSession, type SpeechRecognitionLike } from "@shared/speechSession";
import type { WireSegment } from "@shared/wire";
import { api } from "../api";
import { GlossaryEditor } from "../components/GlossaryEditor";
import { LanguagePair } from "../components/LanguagePair";
import { VoiceControls } from "../components/VoiceControls";
import { useSpeaker } from "../hooks/useSpeaker";
import { loadGlossary, saveGlossary } from "../lib/glossaryStore";
import { unlockAudioSync } from "../lib/speaker";

interface Turn {
  id: string;
  source: string;
  translation: string;
  audioUrl: string | null;
  lang: LangCode;
}

export function InterpretPage() {
  const speaker = useSpeaker();
  const [source, setSource] = useState<LangCode>("en");
  const [target, setTarget] = useState<LangCode>("hu");
  const [terms, setTerms] = useState<string[]>(() => loadGlossary());
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showGlossary, setShowGlossary] = useState(false);
  const [voicing, setVoicing] = useState(false);
  const sessionRef = useRef<{ stop: () => void; hold: () => void; release: () => boolean } | null>(null);
  const wantsListen = useRef(false);

  const latest = turns[0];

  useEffect(() => () => sessionRef.current?.stop(), []);

  async function translateLine(text: string, spoken: LangCode, heard: LangCode) {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ segment: WireSegment }>("/api/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, sourceLang: spoken, targetLang: heard, glossary: terms }),
      });
      const turn: Turn = {
        id: data.segment.id,
        source: data.segment.sourceText,
        translation: data.segment.translatedText,
        audioUrl: data.segment.audioUrl,
        lang: data.segment.targetLang,
      };
      setTurns((current) => [turn, ...current].slice(0, 12));
      if (speaker.enabled) await speakTurn(turn);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not translate that line.");
    } finally {
      setBusy(false);
    }
  }

  function endSession() {
    sessionRef.current?.stop();
    sessionRef.current = null;
    setListening(false);
    setInterim("");
  }

  function stopListening() {
    wantsListen.current = false;
    endSession();
  }

  async function speakTurn(turn: Turn) {
    const resume = wantsListen.current;
    if (resume) sessionRef.current?.hold();
    setVoicing(true);
    if (resume) await new Promise((resolve) => window.setTimeout(resolve, 150));
    if (resume && !wantsListen.current) {
      setVoicing(false);
      return;
    }
    await speaker.play({
      id: turn.id,
      text: turn.translation,
      lang: turn.lang,
      audioUrl: turn.audioUrl,
    });
    setVoicing(false);
    if (resume && wantsListen.current) sessionRef.current?.release();
  }

  function startListening(spoken: LangCode, heard: LangCode): boolean {
    endSession();
    const host = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = host.SpeechRecognition ?? host.webkitSpeechRecognition;
    if (!Ctor) {
      setError("This browser has no speech recognizer. Use Try sample phrase, or open Chrome, Edge, or Safari.");
      return false;
    }
    const rec = new Ctor();
    const session = openSpeechSession(rec, {
      langTag: speechTag(spoken),
      onInterim: (text) => {
        setInterim(text);
        if (text) setError("");
      },
      onPhrase: (phrase) => {
        void translateLine(phrase, spoken, heard);
      },
      onError: (message) => setError(message),
      onFatal: () => {
        wantsListen.current = false;
        sessionRef.current?.stop();
        sessionRef.current = null;
        setListening(false);
        setInterim("");
      },
      onHearing: () => undefined,
    });
    if (!session.start()) {
      session.stop();
      return false;
    }
    sessionRef.current = session;
    setListening(true);
    return true;
  }

  function onMic() {
    unlockAudioSync();
    setError("");
    if (listening || voicing) {
      speaker.cancel();
      stopListening();
      setVoicing(false);
      return;
    }
    wantsListen.current = true;
    if (!startListening(source, target)) wantsListen.current = false;
  }

  function onFlip() {
    const nextSource = target;
    const nextTarget = source;
    setSource(nextSource);
    setTarget(nextTarget);
    if (listening) startListening(nextSource, nextTarget);
  }

  return (
    <div className="interpret">
      <div className="interpret-top">
        <LanguagePair
          id="interpret"
          source={source}
          target={target}
          onChange={(spoken, heard) => {
            setSource(spoken);
            setTarget(heard);
            if (listening) startListening(spoken, heard);
          }}
        />
        <button type="button" className="btn ghost flip-label" onClick={onFlip}>
          Flip to {langLabel(target)} → {langLabel(source)}
        </button>
      </div>

      <article className="now-card interpret-card" aria-live="polite">
        <p className="now-kicker">{voicing ? "Speaking…" : busy ? "Translating" : listening ? "Listening" : "Face to face"}</p>
        <h1 data-testid="interpret-translation" dir={langDir(latest?.lang ?? target)} lang={speechTag(latest?.lang ?? target)}>
          {latest?.translation ?? (interim || "Tap the mic and speak.")}
        </h1>
        <p className="now-source" data-testid="interpret-source">
          {interim || latest?.source || `${langLabel(source)} → ${langLabel(target)}`}
        </p>
      </article>

      <button
        type="button"
        className={listening || voicing ? "mic live" : "mic"}
        data-testid="mic-button"
        aria-pressed={listening}
        onClick={onMic}
      >
        <svg viewBox="0 0 24 24" aria-hidden>
          <path
            d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z"
            fill="currentColor"
          />
          <path d="M6 11a6 6 0 0 0 12 0M12 17v4M8 21h8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <span>{voicing ? "Speaking…" : listening ? "Listening" : "Tap to Listen"}</span>
      </button>

      <button
        type="button"
        className="textish"
        data-testid="sample-phrase"
        onClick={() => {
          unlockAudioSync();
          void translateLine(demoPhrase(source), source, target);
        }}
      >
        Try Sample Phrase
      </button>

      <VoiceControls enabled={speaker.enabled} rate={speaker.rate} onEnabled={speaker.setEnabled} onRate={speaker.setRate} />

      {error ? <p className="banner">{error}</p> : null}
      {speaker.playbackError ? (
        <p className="hint" data-testid="audio-note">
          {speaker.playbackError}
        </p>
      ) : null}

      {turns.length > 1 ? (
        <ol className="history compact">
          {turns.slice(1).map((turn) => (
            <li key={turn.id}>
              <div>
                <p dir={langDir(turn.lang)} lang={speechTag(turn.lang)}>
                  {turn.translation}
                </p>
                <small>{turn.source}</small>
              </div>
              <button
                type="button"
                onClick={() => {
                  unlockAudioSync();
                  void speakTurn(turn);
                }}
              >
                Replay
              </button>
            </li>
          ))}
        </ol>
      ) : null}

      <button type="button" className="textish" onClick={() => setShowGlossary((value) => !value)}>
        {showGlossary ? "Hide Glossary" : "Brand Glossary"}
      </button>
      {showGlossary ? (
        <GlossaryEditor
          terms={terms}
          onChange={(next) => {
            setTerms(saveGlossary(next));
          }}
        />
      ) : null}
    </div>
  );
}
