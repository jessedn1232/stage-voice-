import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LANGS } from "@shared/languages";
import { isRoomCode, normalizeRoomCode } from "@shared/rooms";
import { ShareButton } from "../components/ShareButton";
import { loadGlossary } from "../lib/glossaryStore";
import { rememberedRoomCode, startHostRoom } from "../lib/hostRoom";
import { appShare } from "../lib/share";

export function Landing() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [roomName, setRoomName] = useState(rememberedRoomCode);
  const [error, setError] = useState("");

  async function startSession() {
    setBusy(true);
    setError("");
    try {
      const room = await startHostRoom({ code: roomName, glossary: loadGlossary() });
      navigate(`/host/${room.code}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the session.");
      setBusy(false);
    }
  }

  return (
    <div className="landing">
      <p className="eyebrow">Live event audio</p>
      <h1>
        Speak in one language.
        <br />
        They hear their own.
      </h1>
      <p className="lede">
        {LANGS.length} languages, including Hungarian, Arabic, and Mandarin. Start a room, put the QR on the projector or in a Zoom share, and every phone plays the language that listener picked.
        The same translator sits on one device when the conversation is face to face.
      </p>
      <p className="zoom-landing">
        <Link to="/zoom">Using Zoom?</Link> Open the setup guide — paste the listen link in chat, or translate a Zoom tab.
      </p>
      <ul className="trust">
        <li>{LANGS.length} languages</li>
        <li>Live captions</li>
        <li>Headphone audio</li>
        <li>Face to face</li>
      </ul>

      <div className="landing-share">
        <ShareButton label="Share Vital Voice" testId="share-app" payload={() => appShare(window.location.origin)} />
      </div>

      <div className="mode-grid">
        <article className="mode mode-hero">
          <p className="mode-kicker">Primary</p>
          <h2>Live Event Host</h2>
          <p>One click opens a room code, a join link, and a scannable QR code for the audience.</p>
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
          <button type="button" className="btn primary xl" data-testid="start-session" disabled={busy} onClick={() => void startSession()}>
            {busy ? "Opening the Room…" : <>Start Live Session <span className="arrow" aria-hidden="true">→</span></>}
          </button>
        </article>

        <article className="mode">
          <h2>Join with Headphones</h2>
          <p>Scan the code on stage, or type it if you are already in the Zoom chat.</p>
          <form
            className="join-form"
            onSubmit={(event) => {
              event.preventDefault();
              const next = normalizeRoomCode(code);
              if (!isRoomCode(next)) {
                setError("Enter the room code or a name like vital-team.");
                return;
              }
              navigate(`/listen/${next}`);
            }}
          >
            <input
              data-testid="join-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Room code or vital-team"
              aria-label="Room code"
              maxLength={32}
              autoCapitalize="none"
            />
            <button type="submit" className="btn ghost" data-testid="join-submit">
              Listen
            </button>
          </form>
        </article>

        <article className="mode">
          <h2>1-on-1 Interpreter</h2>
          <p>One phone between two people. Tap the mic, flip direction, read or hear the line.</p>
          <button type="button" className="btn ghost" data-testid="mode-interpret" onClick={() => navigate("/interpret")}>
            Open Interpreter
          </button>
        </article>
      </div>

      {error ? <p className="banner">{error}</p> : null}

      <ol className="steps">
        <li>
          <strong>01</strong>
          <span>Host starts the room and chooses the speaking language and the audience default. Vital Health terms stay protected.</span>
        </li>
        <li>
          <strong>02</strong>
          <span>Show the QR on the projector, or share that full-screen view in Zoom.</span>
        </li>
        <li>
          <strong>03</strong>
          <span>Listeners pick their language and tap once. Captions and the AI voice follow that choice.</span>
        </li>
      </ol>
    </div>
  );
}
