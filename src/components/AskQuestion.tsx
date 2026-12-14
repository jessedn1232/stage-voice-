import { useState } from "react";
import type { LangCode } from "@shared/languages";
import { QUESTION_MAX_LENGTH } from "@shared/rooms";
import { api } from "../api";
import { listenerKey } from "../lib/hostRoom";

export function AskQuestion({ code, lang }: { code: string; lang: LangCode }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await api(`/api/rooms/${code}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, lang, listenerId: listenerKey() }),
      });
      setText("");
      setNote("Sent to the host.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send that question.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="ask-box"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor="ask-question">Ask a question</label>
      <textarea
        id="ask-question"
        data-testid="ask-question"
        value={text}
        maxLength={QUESTION_MAX_LENGTH}
        rows={3}
        placeholder="Type in your language…"
        onChange={(event) => setText(event.target.value)}
      />
      <div className="row">
        <button type="submit" className="btn green" disabled={busy || !text.trim()}>
          {busy ? "Sending…" : "Send question"}
        </button>
        <span className="pair-note">
          {text.length}/{QUESTION_MAX_LENGTH}
        </span>
      </div>
      <p className="pair-note">The host sees your question in their language.</p>
      {note ? <p className="pair-note">{note}</p> : null}
      {error ? <p className="banner">{error}</p> : null}
    </form>
  );
}
