import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { defaultLanguageRooms, languageRoomCounts, normalizeLanguageRooms } from "@shared/languageRooms";
import { langDir, langLabel, speechTag, type LangCode } from "@shared/languages";
import {
  hostCaptureCopy,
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
import { LanguageRoomCounts, LanguageRoomField } from "../components/LanguageRooms";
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

function audioSourceFromState(state: unknown): AudioSource {
  if (!state || typeof state !== "object" || !("audioSource" in state)) return "mic";
  return (state as { audioSource?: unknown }).audioSource === "tab" ? "tab" : "mic";
}

export function HostStudio() {
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();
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
  const [audioSource, setAudioSource] = useState<AudioSource>(() => audioSourceFromState(location.state));
  const [draftSource, setDraftSource] = useState<LangCode>("en");
  const [draftTarget, setDraftTarget] = useState<LangCode>("hu");
  const [draftRooms, setDraftRooms] = useState<LangCode[]>(() => defaultLanguageRooms("en", "hu"));
  const [setupOpen, setSetupOpen] = useState(true);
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
  const offered = code && room?.languageRooms?.length ? room.languageRooms : draftRooms;
  const paused = room?.paused ?? false;
  const broadcasting = micOn || paused;

  useEffect(() => {
    setSetupOpen(!broadcasting);
  }, [broadcasting]);

  useEffect(() => {
    if (audioSource !== "tab") return;
    if (tabAudioSupport(navigator.userAgent) !== "ok") {
      setModelStatus("");
      return;
    }
    let cancel = false;
    void preloadTabModel((status) => {
      if (!cancel) setModelStatus(status);
    }).catch((cause: unknown) => {
      if (cancel) return;
      setModelStatus("");
      setError(cause instanceof Error ? cause.message : "The free speech model could not load. The microphone still works.");
    });
    return () => {
      cancel = true;
    };
  }, [audioSource]);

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
      const created = await startHostRoom({
        code: roomName,
        glossary: loadGlossary(),
        sourceLang: draftSource,
        targetLang: draftTarget,
        languageRooms: normalizeLanguageRooms(draftRooms, draftSource, draftTarget),
      });
      navigate(`/host/${created.code}`, { state: { audioSource } });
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
      languageRooms: normalizeLanguageRooms(offered, source, target),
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
      await navigator.clipboard.writeText(zoomChatMessage(joinUrl(code), offered));
      setChatCopied(true);
      window.setTimeout(() => setChatCopied(false), 1600);
    } catch {
      setError("Select the Zoom message and copy it.");
    }
  }

  function toggleLanguageRoom(lang: LangCode) {
    const source = code ? sourceLang : draftSource;
    const target = code ? targetLang : draftTarget;
    if (lang === source || lang === target) return;
    const next = normalizeLanguageRooms(
      offered.includes(lang) ? offered.filter((item) => item !== lang) : [...offered, lang],
      source,
      target,
    );
    if (!code) {
      setDraftRooms(next);
      return;
    }
    void saveLanguageRooms(next);
  }

  async function saveLanguageRooms(languages: LangCode[]) {
    if (!code) return;
    ingest({
      type: "config",
      sourceLang,
      targetLang,
      glossary: terms,
      languageRooms: languages,
    });
    try {
      await api(`/api/rooms/${code}/language-rooms`, {
        method: "PUT",
        headers: hostHeaders(),
        body: JSON.stringify({ languages }),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update language rooms.");
    }
  }

  if (!code) {
    const preview = hostCaptureCopy(audioSource, mode);
    return (
      <div className="studio start-only">
        <div className="host-steps">
          <p className="eyebrow">Live event</p>
          <h1 className="studio-title">Host the event</h1>
          <HostStepper current={1} />
        </div>
        <section className="step-card host-setup" aria-labelledby="setup-title">
          <StepHead n={1} title="Set up the event" id="setup-title" />
          <label className="device">
            <span>Event name</span>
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
          <p className="pair-note">Leave this blank for a one-time code. A name like vital-team keeps the same link and QR.</p>
          <LanguagePair
            source={draftSource}
            target={draftTarget}
            onChange={(nextSource, nextTarget) => {
              setDraftSource(nextSource);
              setDraftTarget(nextTarget);
              setDraftRooms((current) => normalizeLanguageRooms(current, nextSource, nextTarget));
            }}
          />
          <p className="pair-note">Listeners join a language room, and can still switch to any language on their phone.</p>
          <LanguageRoomField source={draftSource} target={draftTarget} selected={draftRooms} onToggle={toggleLanguageRoom} />
          <SourcePicker
            value={audioSource}
            onMic={() => {
              setAudioSource("mic");
              setModelStatus("");
              setError("");
            }}
            onTab={() => {
              setAudioSource("tab");
              setError("");
            }}
          />
          <CaptureHelp summary={preview.summary} help={preview.help} />
          <button type="button" className="btn primary xl" data-testid="start-session" disabled={creating} onClick={() => void startRoom()}>
            {creating ? "Opening the Room…" : <>Start Live Session <span className="arrow" aria-hidden="true">→</span></>}
          </button>
          {error ? <p className="banner">{error}</p> : null}
        </section>
        <aside className="host-aside">
          <section className="step-card" aria-labelledby="invite-preview">
            <StepHead n={2} title="Invite the audience" id="invite-preview" />
            <p className="pair-note">After you start, a QR code, a join link, and a Zoom chat message show up here.</p>
          </section>
          <section className="step-card" aria-labelledby="live-preview">
            <StepHead n={3} title="Go live" id="live-preview" />
            <p className="pair-note">Turn on the microphone, or share the Zoom tab, when people have joined. You can pause or mute at any time.</p>
          </section>
        </aside>
      </div>
    );
  }

  if (conflict) {
    return (
      <section className="empty-studio">
        <h1 className="studio-title">Room already live</h1>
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
        <h1 className="studio-title">{error ? "Could not open the room" : "Opening the room…"}</h1>
        {error ? <p className="banner">{error}</p> : null}
      </section>
    );
  }

  if (missing) {
    return (
      <section className="empty-studio">
        <h1 className="studio-title">This room is not active</h1>
        <button type="button" className="btn primary" onClick={() => navigate("/host")}>
          Start a New Session <span className="arrow" aria-hidden="true">→</span>
        </button>
      </section>
    );
  }

  const lines = [...(room?.segments ?? [])].reverse();
  const link = joinUrl(code);
  const tabSupport = tabAudioSupport(navigator.userAgent);
  const captureCopy = hostCaptureCopy(audioSource, mode);
  const goLabel =
    audioSource === "tab" ? (micOn ? "Stop Zoom Audio" : "Share Zoom Tab") : micOn ? "Stop Microphone" : "Enable Microphone";
  const muteLabel =
    audioSource === "tab"
      ? muted
        ? "Unmute Zoom Audio"
        : "Mute Zoom Audio"
      : muted
        ? "Unmute Microphone"
        : "Mute Microphone";
  const sourcePicker = (
    <SourcePicker
      value={audioSource}
      onMic={() => {
        setAudioSource("mic");
        setMicOn(false);
        setModelStatus("");
        setError("");
      }}
      onTab={() => {
        setAudioSource("tab");
        setMicOn(false);
        setError("");
      }}
    />
  );

  const setupCard = (
    <section className="step-card host-setup" aria-labelledby="setup-title">
      <div className="step-head">
        <span className="step-num" aria-hidden="true">
          1
        </span>
        <div className="step-heading">
          <h2 id="setup-title">Set up the event</h2>
          <p className="step-summary">
            {langLabel(sourceLang)} to {langLabel(targetLang)} · {audioSource === "tab" ? "Zoom tab" : "Microphone"} · {offered.length}{" "}
            language rooms
          </p>
        </div>
        <button
          type="button"
          className="btn ghost"
          data-testid="setup-toggle"
          aria-expanded={setupOpen}
          aria-controls="setup-panel"
          onClick={() => setSetupOpen((open) => !open)}
        >
          {setupOpen ? "Done" : "Edit setup"}
        </button>
      </div>
      {setupOpen ? (
        <div id="setup-panel" className="setup-panel">
          <p className="pair-note">
            Room {code}. {custom ? "This name keeps the same join link next time." : "This code works for this event."}
          </p>
          <LanguagePair
            source={sourceLang}
            target={targetLang}
            onChange={(nextSource, nextTarget) => {
              if (micOn && audioSource === "mic") startCapture({ sourceLang: nextSource, mode });
              void updateLanguages(nextSource, nextTarget);
            }}
          />
          <p className="pair-note">Listeners join a language room, and can still switch to any language on their phone.</p>
          <LanguageRoomField source={sourceLang} target={targetLang} selected={offered} onToggle={toggleLanguageRoom} />
          {setupOpen ? sourcePicker : null}
          <GlossaryEditor terms={terms} onChange={(next) => void updateGlossary(next)} />
        </div>
      ) : null}
    </section>
  );

  const inviteCard = (
    <section className="step-card host-invite" aria-labelledby="invite-title">
      <StepHead n={2} title="Invite the audience" id="invite-title" note="QR code, link, and Zoom chat." />
      <p className="count" data-testid="listener-count">
        <strong>{room?.listenerCount ?? 0}</strong> listening
        <span className={connected ? "dot on" : "dot"} />
        {status === "live" ? "Live" : status === "reconnecting" ? "Reconnecting" : "Connecting"}
      </p>
      <LanguageRoomCounts rows={languageRoomCounts(offered, room?.byLanguage ?? [])} />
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
        <label htmlFor="zoom-chat-message">Paste this in the Zoom chat</label>
        <textarea
          id="zoom-chat-message"
          data-testid="zoom-chat-message"
          readOnly
          rows={Math.min(12, 4 + offered.length)}
          spellCheck={false}
          value={zoomChatMessage(link, offered)}
        />
        <div className="row">
          <button type="button" className="btn ghost" data-testid="copy-zoom-chat" onClick={() => void copyZoomChat()}>
            {chatCopied ? "Copied" : "Copy Zoom chat links"}
          </button>
        </div>
      </div>
    </section>
  );

  const liveCard = (
    <section className={micOn && !paused ? "step-card host-live is-on" : "step-card host-live"} aria-labelledby="live-title">
      <StepHead n={3} title="Go live" id="live-title" note={audioSource === "tab" ? "Zoom tab" : "Microphone"} />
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
          <CaptureHelp summary={captureCopy.summary} help={captureCopy.help} />
          {error ? (
            <p className="banner" data-testid="broadcast-error">
              {error}
            </p>
          ) : null}
        </div>
        <div className="level-block">
          <span className="caption-kicker">Level</span>
          <LevelMeter className="lg" level={micOn && !paused ? level : 0} />
        </div>
        {setupOpen ? null : sourcePicker}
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
        <div className="live-actions">
          <button
            type="button"
            className={micOn ? "btn green xl go-live is-on" : "btn green xl go-live"}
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
            {goLabel}
          </button>
          <div className="live-secondary">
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
              {muteLabel}
            </button>
          </div>
        </div>
        <div className="live-caption-box">
          <p className="caption-kicker">Live caption</p>
          {interim ? (
            <p className="interim" data-testid="interim">
              {interim}
            </p>
          ) : (
            <p className="interim is-empty">Words you say show up here.</p>
          )}
        </div>
        {!setupOpen ? (
          <button
            type="button"
            className="textish"
            onClick={() => {
              setSetupOpen(true);
              window.requestAnimationFrame(() => {
                document.getElementById("setup-title")?.scrollIntoView({ block: "nearest" });
              });
            }}
          >
            Edit languages or audio
          </button>
        ) : null}
      </div>
      <form
        className="broadcast-box"
        onSubmit={(event) => {
          event.preventDefault();
          void sendManual(draft);
        }}
      >
        <label htmlFor="manual">Or type a line</label>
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
    </section>
  );

  const captionsCard = (
    <section className="step-card host-captions" aria-live="polite">
      <header className="feed-head">
        <h2>Live captions</h2>
        <p>
          {langLabel(sourceLang)} → {langLabel(targetLang)}
        </p>
      </header>
      {lines.length === 0 ? (
        <p className="waiting">Captions show up here. Send the demo phrase to test before anyone joins.</p>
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
  );

  const modal =
    stage && qr ? (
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
    ) : null;

  return (
    <>
      <div className={broadcasting ? "studio is-live" : "studio"}>
        <div className="host-steps">
          <div className="host-title-row">
            <div>
              <p className="eyebrow">Live event</p>
              <h1 className="studio-title">Host the event</h1>
            </div>
            <p className={custom ? "room-code slug" : "room-code"} data-testid="room-code">
              {code}
            </p>
          </div>
          <HostStepper current={broadcasting ? 3 : setupOpen ? 1 : 2} />
        </div>
        {broadcasting ? (
          <>
            {liveCard}
            {inviteCard}
            {captionsCard}
            {setupCard}
          </>
        ) : (
          <>
            {setupCard}
            {inviteCard}
            {liveCard}
            {captionsCard}
          </>
        )}
      </div>
      {modal}
    </>
  );
}

function HostStepper({ current }: { current: 1 | 2 | 3 }) {
  const steps = [
    { n: 1 as const, label: "Set up" },
    { n: 2 as const, label: "Invite" },
    { n: 3 as const, label: "Go live" },
  ];
  return (
    <ol className="host-stepper" aria-label="Hosting steps" data-testid="host-stepper">
      {steps.map((step) => (
        <li key={step.n} className={step.n === current ? "current" : step.n < current ? "done" : undefined} aria-current={step.n === current ? "step" : undefined}>
          <span className="step-index">{step.n}</span>
          <span>{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

function StepHead({ n, title, id, note }: { n: number; title: string; id: string; note?: string }) {
  return (
    <div className="step-head">
      <span className="step-num" aria-hidden="true">
        {n}
      </span>
      <div className="step-heading">
        <h2 id={id}>{title}</h2>
        {note ? <p className="step-summary">{note}</p> : null}
      </div>
    </div>
  );
}

function SourcePicker({ value, onMic, onTab }: { value: AudioSource; onMic: () => void; onTab: () => void }) {
  return (
    <fieldset className="source-picker" data-testid="audio-source">
      <legend>Audio source</legend>
      <div className="source-options">
        <label className={value === "mic" ? "on" : undefined}>
          <input type="radio" name="audio-source" value="mic" data-testid="source-mic" checked={value === "mic"} onChange={onMic} />
          Microphone
        </label>
        <label className={value === "tab" ? "on" : undefined}>
          <input type="radio" name="audio-source" value="tab" data-testid="source-tab" checked={value === "tab"} onChange={onTab} />
          Zoom / tab audio
        </label>
      </div>
    </fieldset>
  );
}

function CaptureHelp({ summary, help }: { summary: string; help: string }) {
  return (
    <div className="capture-help">
      <p className="capture-summary" data-testid="capture-mode">
        {summary}
      </p>
      <details className="help-disclosure">
        <summary>Help</summary>
        <div className="help-body">
          <p>{help}</p>
          <Link to="/zoom">Read the Zoom guide</Link>
        </div>
      </details>
    </div>
  );
}
