import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { langDir, langNative, languageOptionLabel, speechTag, type LangCode } from "@shared/languages";
import {
  TAB_AUDIO_LIMIT,
  tabAudioBlockedMessage,
  tabAudioSupport,
  zoomChatMessage,
  type AudioSource,
} from "@shared/tabAudio";
import { demoPhrase } from "@shared/phrasebook";
import { isCustomRoomCode, normalizeRoomCode } from "@shared/rooms";
import type { WireSegment } from "@shared/wire";
import { api } from "../api";
import { GlossaryEditor } from "../components/GlossaryEditor";
import { LanguagePair } from "../components/LanguagePair";
import { LevelMeter } from "../components/LevelMeter";
import { Mark } from "../components/Mark";
import { QuestionPanel } from "../components/QuestionPanel";
import { TranscriptDownload } from "../components/TranscriptDownload";
import { useCapture } from "../hooks/useCapture";
import { useHealth } from "../hooks/useHealth";
import { useRoom } from "../hooks/useRoom";
import { ShareButton } from "../components/ShareButton";
import { loadGlossary, saveGlossary } from "../lib/glossaryStore";
import { hostHeaders, hostSecret, rememberedRoomCode, startHostRoom } from "../lib/hostRoom";
import { joinUrl, qrDataUrl } from "../lib/qr";
import { roomShare } from "../lib/share";
import { unlockAudioSync } from "../lib/speaker";
import { preloadTabModel } from "../lib/tabWhisper";

export function HostStudio() {
  const params = useParams();
  const navigate = useNavigate();
  const code = params.code ? normalizeRoomCode(params.code) : null;
  const custom = Boolean(code && isCustomRoomCode(code));
  const [ready, setReady] = useState(!custom);
  const [trackedCode, setTrackedCode] = useState(code);
  const [conflict, setConflict] = useState("");
  const [missing, setMissing] = useState(false);
  if (trackedCode !== code) {
    setTrackedCode(code);
    setReady(!(code && isCustomRoomCode(code)));
    setConflict("");
    setMissing(false);
  }
  const [roomName, setRoomName] = useState(rememberedRoomCode);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const { room, connected, status, ingest } = useRoom(code && ready ? code : null, "host");
  const health = useHealth();
  const [qr, setQr] = useState("");
  const [stage, setStage] = useState(false);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [micOn, setMicOn] = useState(false);
  const [audioSource, setAudioSource] = useState<AudioSource>("mic");
  const [modelStatus, setModelStatus] = useState("");
  const [chatCopied, setChatCopied] = useState(false);
  const [deviceId, setDeviceId] = useState("");
  const [interim, setInterim] = useState("");
  const [level, setLevel] = useState(0);
  const [hearing, setHearing] = useState(false);
  const [terms, setTerms] = useState<string[]>(() => loadGlossary());
  const [termsReady, setTermsReady] = useState(false);

  const mode = health?.translationEngine === "openai" ? "neural" : "browser";
  const sourceLang = room?.sourceLang ?? "en";
  const targetLang = room?.targetLang ?? "hu";
  const paused = room?.paused ?? false;

  useEffect(() => {
    if (!room || termsReady) return;
    setTerms(room.glossary);
    setTermsReady(true);
  }, [room, termsReady]);

  useEffect(() => {
    if (!code) return;
    if (!isCustomRoomCode(code)) {
      let cancel = false;
      fetch(`/api/rooms/${encodeURIComponent(code)}`)
        .then((response) => {
          if (!cancel && response.status === 404) setMissing(true);
        })
        .catch(() => undefined);
      return () => {
        cancel = true;
      };
    }
    let cancel = false;
    setReady(false);
    void (async () => {
      try {
        await startHostRoom({ code, glossary: loadGlossary() });
        if (!cancel) setReady(true);
      } catch (cause) {
        if (cancel) return;
        const message = cause instanceof Error ? cause.message : "Could not open that room.";
        if (/another host/i.test(message)) setConflict(message);
        else setError(message);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [code]);

  useEffect(() => {
    if (!code) return;
    let cancel = false;
    void qrDataUrl(joinUrl(code)).then((url) => {
      if (!cancel) setQr(url);
    });
    return () => {
      cancel = true;
    };
  }, [code]);

  useEffect(() => {
    if (!stage) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStage(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [stage]);

  const { devices, start: startCapture } = useCapture({
    active: Boolean(code) && micOn && !paused,
    mode,
    source: audioSource,
    deviceId,
    sourceLang,
    onInterim: setInterim,
    onLevel: setLevel,
    onHearing: setHearing,
    onError: setError,
    onStopped: () => setMicOn(false),
    onModel: setModelStatus,
    onPhraseText: (text) => {
      void broadcastText(text).catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not broadcast that line.");
      });
    },
    onPhraseAudio: (blob) => {
      void broadcastAudio(blob);
    },
  });

  async function startRoom() {
    setCreating(true);
    setError("");
    try {
      const created = await startHostRoom({ code: roomName, glossary: loadGlossary() });
      navigate(`/host/${created.code}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the session.");
      setCreating(false);
    }
  }

  async function broadcastText(text: string) {
    if (!code || paused || mutedRef.current) return;
    setError("");
    const data = await api<{ segment: WireSegment }>(`/api/rooms/${code}/utterance`, {
      method: "POST",
      headers: hostHeaders(),
      body: JSON.stringify({ text }),
    });
    ingest({ type: "segment", segment: data.segment, listenerCount: room?.listenerCount ?? 0 });
  }

  async function broadcastAudio(blob: Blob) {
    if (!code || paused || mutedRef.current) return;
    setError("");
    const response = await fetch(`/api/rooms/${code}/utterance`, {
      method: "POST",
      headers: { "Content-Type": blob.type || "audio/webm", "x-host-secret": hostSecret() },
      body: blob,
    });
    const data = (await response.json().catch(() => ({}))) as { segment?: WireSegment; message?: string };
    if (!response.ok || !data.segment) {
      setError(data.message || "Could not transcribe that phrase.");
      return;
    }
    ingest({ type: "segment", segment: data.segment, listenerCount: room?.listenerCount ?? 0 });
  }

  async function sendManual(text: string) {
    if (mutedRef.current) {
      setError(audioSource === "tab" ? "Zoom audio muted. Unmute to send a line." : "Microphone muted. Unmute to send a line.");
      return;
    }
    setBusy(true);
    try {
      await broadcastText(text);
      setDraft("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not broadcast that line.");
    } finally {
      setBusy(false);
    }
  }

  async function updateLanguages(source: LangCode, target: LangCode) {
    if (!code) return;
    ingest({
      type: "config",
      sourceLang: source,
      targetLang: target,
      glossary: terms,
    });
    try {
      await api(`/api/rooms/${code}/languages`, {
        method: "PUT",
        headers: hostHeaders(),
        body: JSON.stringify({ sourceLang: source, targetLang: target }),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change languages.");
    }
  }

  async function updateGlossary(next: string[]) {
    const saved = saveGlossary(next);
    setTerms(saved);
    if (!code) return;
    try {
      await api(`/api/rooms/${code}/glossary`, {
        method: "PUT",
        headers: hostHeaders(),
        body: JSON.stringify({ terms: saved }),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the glossary.");
    }
  }

  async function togglePause() {
    if (!code || !room) return;
    const next = !room.paused;
    ingest({ type: "control", paused: next });
    if (next) setMicOn(false);
    try {
      await api(`/api/rooms/${code}/control`, {
        method: "PUT",
        headers: hostHeaders(),
        body: JSON.stringify({ paused: next }),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not pause.");
    }
  }

  async function copyLink() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(joinUrl(code));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Select the join link and copy it.");
    }
  }

  async function copyZoomChat() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(zoomChatMessage(joinUrl(code)));
      setChatCopied(true);
      window.setTimeout(() => setChatCopied(false), 1600);
    } catch {
      setError("Select the Zoom message and copy it.");
    }
  }

  if (!code) {
    return (
      <section className="empty-studio">
        <p className="eyebrow">Host studio</p>
        <h1>Open a live room</h1>
        <p className="lede">The audience joins with a code. You can test the whole path with the demo phrase before anyone scans.</p>
        <label className="device">
          <span>Permanent room name</span>
          <input
            data-testid="custom-room"
            value={roomName}
            onChange={(event) => setRoomName(event.target.value.toLowerCase())}
            placeholder="vital-team"
            aria-label="Permanent room name"
            maxLength={32}
            autoCapitalize="none"
          />
        </label>
        <p className="pair-note">Leave this blank for a one-time code. A name like vital-team keeps the same join link and QR.</p>
        <button type="button" className="btn primary xl" data-testid="start-session" disabled={creating} onClick={() => void startRoom()}>
          {creating ? "Opening the Room…" : <>Start Live Session <span className="arrow" aria-hidden="true">→</span></>}
        </button>
        {error ? <p className="banner">{error}</p> : null}
      </section>
    );
  }

  if (conflict) {
    return (
      <section className="empty-studio">
        <h1>Room already live</h1>
        <p className="banner" data-testid="room-conflict">
          {conflict}
        </p>
        <button type="button" className="btn primary" onClick={() => navigate("/host")}>
          Choose Another Name
        </button>
      </section>
    );
  }

  if (custom && !ready) {
    return (
      <section className="empty-studio">
        <h1>{error ? "Could not open the room" : "Opening the room…"}</h1>
        {error ? <p className="banner">{error}</p> : null}
      </section>
    );
  }

  if (missing) {
    return (
      <section className="empty-studio">
        <h1>This room is not active</h1>
        <button type="button" className="btn primary" onClick={() => navigate("/host")}>
          Start a New Session <span className="arrow" aria-hidden="true">→</span>
        </button>
      </section>
    );
  }

  const lines = [...(room?.segments ?? [])].reverse();
  const link = joinUrl(code);
  const tabSupport = tabAudioSupport(navigator.userAgent);

  return (
    <div className="studio">
      <section className="booth">
        <div className="code-block">
          <p className="eyebrow">Room</p>
          <p className={custom ? "room-code slug" : "room-code"} data-testid="room-code">
            {code}
          </p>
          <p className="count" data-testid="listener-count">
            <strong>{room?.listenerCount ?? 0}</strong> listening
            <span className={connected ? "dot on" : "dot"} />
            {status === "live" ? "Live" : status === "reconnecting" ? "Reconnecting" : "Connecting"}
          </p>
          <p className="lang-tally" data-testid="listener-languages">
            {(room?.byLanguage ?? []).length === 0
              ? "Languages appear as people join"
              : (room?.byLanguage ?? []).map((item) => `${langNative(item.lang)} ${item.count}`).join(" · ")}
          </p>
          <div className="qr-share">
            {qr ? <img className="qr" data-testid="qr-image" src={qr} alt={`QR code to join room ${code}`} /> : <div className="qr skeleton" />}
            <ShareButton label="Share join link" testId="share-join" payload={() => roomShare(window.location.origin, code)} />
          </div>
          <p className="join-link">{link}</p>
          <div className="row">
            <button type="button" className="btn ghost" onClick={() => void copyLink()}>
              {copied ? "Copied" : "Copy Join Link"}
            </button>
            <button type="button" className="btn green" data-testid="show-qr" onClick={() => setStage(true)}>
              Show QR on Stage
            </button>
            <Link className="btn ghost" to="/zoom">
              Zoom setup
            </Link>
          </div>
          <div className="zoom-chat">
            <label htmlFor="zoom-chat-message">Message for Zoom chat</label>
            <textarea
              id="zoom-chat-message"
              data-testid="zoom-chat-message"
              readOnly
              rows={4}
              spellCheck={false}
              value={zoomChatMessage(link)}
            />
            <div className="row">
              <button type="button" className="btn ghost" data-testid="copy-zoom-chat" onClick={() => void copyZoomChat()}>
                {chatCopied ? "Copied" : "Copy for Zoom Chat"}
              </button>
            </div>
          </div>
        </div>

        <LanguagePair
          source={sourceLang}
          target={targetLang}
          onChange={(nextSource, nextTarget) => {
            if (micOn && audioSource === "mic") startCapture({ sourceLang: nextSource, mode });
            void updateLanguages(nextSource, nextTarget);
          }}
        />
        <p className="pair-note">Audience default. Each listener can switch to any language on their phone.</p>

        <div className="mic-box">
          <div className="mic-head">
            <h2>
              {paused
                ? "Paused"
                : muted
                  ? "Muted"
                  : micOn
                    ? hearing
                      ? audioSource === "tab"
                        ? "Hearing Zoom"
                        : "Hearing"
                      : audioSource === "tab"
                        ? "Zoom audio live"
                        : "Microphone live"
                    : audioSource === "tab"
                      ? "Zoom / tab audio"
                      : "Microphone"}
            </h2>
            <p data-testid="capture-mode">
              {audioSource === "tab"
                ? TAB_AUDIO_LIMIT
                : mode === "neural"
                  ? "Neural transcription uses the selected microphone, interface, or Zoom device."
                  : "The speech recognizer listens in the browser. Words appear here as you speak, then go out as a translation."}
            </p>
            {error ? (
              <p className="banner" data-testid="broadcast-error">
                {error}
              </p>
            ) : null}
          </div>
          <fieldset className="source-picker" data-testid="audio-source">
            <legend>Audio source</legend>
            <div className="source-options">
              <label className={audioSource === "mic" ? "on" : undefined}>
                <input
                  type="radio"
                  name="audio-source"
                  value="mic"
                  data-testid="source-mic"
                  checked={audioSource === "mic"}
                  onChange={() => {
                    setAudioSource("mic");
                    setMicOn(false);
                    setModelStatus("");
                    setError("");
                  }}
                />
                Microphone
              </label>
              <label className={audioSource === "tab" ? "on" : undefined}>
                <input
                  type="radio"
                  name="audio-source"
                  value="tab"
                  data-testid="source-tab"
                  checked={audioSource === "tab"}
                  onChange={() => {
                    setAudioSource("tab");
                    setMicOn(false);
                    setError("");
                    if (tabAudioSupport(navigator.userAgent) !== "ok") {
                      setModelStatus("");
                      return;
                    }
                    void preloadTabModel(setModelStatus).catch((cause: unknown) => {
                      setModelStatus("");
                      setError(cause instanceof Error ? cause.message : "The free speech model could not load. The microphone still works.");
                    });
                  }}
                />
                Zoom / tab audio
              </label>
            </div>
          </fieldset>
          <LevelMeter level={micOn && !paused ? level : 0} />
          {audioSource === "tab" && tabSupport !== "ok" ? (
            <p className="banner" data-testid="tab-audio-unsupported">
              {tabAudioBlockedMessage(tabSupport)}
            </p>
          ) : null}
          {audioSource === "tab" && modelStatus ? (
            <p className="model-status" data-testid="model-status">
              {modelStatus}
            </p>
          ) : null}
          {mode === "neural" && audioSource === "mic" ? (
            <label className="device">
              <span>Input</span>
              <select
                data-testid="mic-device"
                value={deviceId}
                onChange={(event) => {
                  const next = event.target.value;
                  setDeviceId(next);
                  if (micOn) startCapture({ deviceId: next, mode });
                }}
                disabled={!micOn}
              >
                <option value="">System default</option>
                {devices.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || "Audio input"}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="row">
            <button
              type="button"
              className="btn green"
              data-testid="mic-toggle"
              aria-pressed={micOn}
              disabled={paused || (audioSource === "tab" && tabSupport !== "ok")}
              onClick={() => {
                unlockAudioSync();
                setError("");
                if (micOn) {
                  setMicOn(false);
                  return;
                }
                const support = tabAudioSupport(navigator.userAgent);
                if (audioSource === "tab" && support !== "ok") {
                  setError(tabAudioBlockedMessage(support));
                  return;
                }
                if (startCapture({ mode, sourceLang, deviceId, source: audioSource })) setMicOn(true);
              }}
            >
              {audioSource === "tab" ? (micOn ? "Stop Zoom Audio" : "Share Zoom Tab") : micOn ? "Stop Microphone" : "Enable Microphone"}
            </button>
            <button type="button" className="btn ghost" data-testid="pause-toggle" onClick={() => void togglePause()}>
              {paused ? "Resume Broadcast" : "Pause Broadcast"}
            </button>
            <button
              type="button"
              className={muted ? "btn green" : "btn ghost"}
              data-testid="mute-toggle"
              aria-pressed={muted}
              disabled={!micOn || paused}
              onClick={() => {
                mutedRef.current = !mutedRef.current;
                setMuted(mutedRef.current);
              }}
            >
              {audioSource === "tab"
                ? muted
                  ? "Unmute Zoom Audio"
                  : "Mute Zoom Audio"
                : muted
                  ? "Unmute Microphone"
                  : "Mute Microphone"}
            </button>
          </div>
          {interim ? (
            <p className="interim" data-testid="interim">
              {interim}
            </p>
          ) : null}
        </div>

        <form
          className="broadcast-box"
          onSubmit={(event) => {
            event.preventDefault();
            void sendManual(draft);
          }}
        >
          <label htmlFor="manual">Broadcast a typed line</label>
          <textarea
            id="manual"
            data-testid="manual-text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Type what you would have said…"
            rows={3}
            disabled={paused}
          />
          <div className="row">
            <button type="submit" className="btn ghost" disabled={paused || busy || !draft.trim()}>
              Broadcast Text
            </button>
            <button
              type="button"
              className="btn green"
              data-testid="send-demo"
              disabled={paused || busy}
              onClick={() => {
                unlockAudioSync();
                void sendManual(demoPhrase(sourceLang));
              }}
            >
              {busy ? "Sending…" : "Send Demo Phrase"}
            </button>
          </div>
        </form>

        {paused ? (
          <p className="banner">
            Paused. The audience will not receive new lines.
            {audioSource === "tab" ? " Share the Zoom tab again after you resume." : ""}
          </p>
        ) : null}
        {muted && !paused ? (
          <p className="banner">{audioSource === "tab" ? "Zoom audio muted. New lines stay on this device." : "Microphone muted. New lines stay on this device."}</p>
        ) : null}

        <GlossaryEditor terms={terms} onChange={(next) => void updateGlossary(next)} />
      </section>

      <section className="feed" aria-live="polite">
        <header className="feed-head">
          <h2>Live transcript</h2>
          <p>
            {languageOptionLabel(sourceLang)} → {languageOptionLabel(targetLang)}
          </p>
        </header>
        {lines.length === 0 ? (
          <p className="waiting">Translations land here. Send the demo phrase to test the headphone path before the room fills.</p>
        ) : (
          <ol className="lines">
            {lines.map((segment) => (
              <li key={segment.id} data-testid="transcript-line">
                <p className="heard" dir={langDir(segment.targetLang)} lang={speechTag(segment.targetLang)}>
                  {segment.translatedText}
                </p>
                <p className="spoken" dir={langDir(segment.sourceLang)} lang={speechTag(segment.sourceLang)}>
                  {segment.sourceText}
                </p>
              </li>
            ))}
          </ol>
        )}
        <QuestionPanel code={code} hostLang={sourceLang} questions={room?.questions ?? []} />
        <TranscriptDownload code={code} />
      </section>

      {stage && qr ? (
        <div className="stage-modal" data-testid="qr-modal" role="dialog" aria-modal="true" aria-label="Room QR code">
          <button type="button" className="stage-close" onClick={() => setStage(false)}>
            Hide
          </button>
          <div className="stage-card">
            <img src={qr} alt={`QR code to join room ${code}`} />
            <p className="stage-brand">
              <Mark />
              <span className="wordmark">
                Vital <span className="voice">Voice</span>
              </span>
            </p>
            <p className="stage-code">{code}</p>
            <p>Scan to listen on headphones</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
