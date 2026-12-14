import { langDir, langNative, speechTag, type LangCode } from "@shared/languages";
import type { AudienceQuestion } from "@shared/wire";
import { api } from "../api";
import { hostHeaders } from "../lib/hostRoom";

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function QuestionPanel({
  code,
  hostLang,
  questions,
}: {
  code: string;
  hostLang: LangCode;
  questions: AudienceQuestion[];
}) {
  const ordered = [...questions].sort((left, right) => {
    const rank = (status: AudienceQuestion["status"]) => (status === "open" ? 0 : status === "answered" ? 1 : 2);
    return rank(left.status) - rank(right.status) || left.createdAt - right.createdAt;
  });

  async function mark(id: string, status: "answered" | "dismissed") {
    await api(`/api/rooms/${code}/questions/${id}`, {
      method: "PUT",
      headers: hostHeaders(),
      body: JSON.stringify({ status }),
    });
  }

  return (
    <section className="question-panel" data-testid="question-panel">
      <header className="feed-head">
        <h2>Questions</h2>
        <p>{questions.filter((question) => question.status === "open").length} open</p>
      </header>
      {ordered.length === 0 ? (
        <p className="waiting">Audience questions show up here, in your language and in theirs.</p>
      ) : (
        <ol className="questions">
          {ordered.map((question) => (
            <li key={question.id} data-testid="audience-question" data-status={question.status}>
              <p className="question-time">
                {clock(question.createdAt)} · {langNative(question.sourceLang)}
                {question.status !== "open" ? ` · ${question.status}` : ""}
              </p>
              <p className="heard" dir={langDir(hostLang)} lang={speechTag(hostLang)}>
                {question.translatedText}
              </p>
              <p className="spoken" dir={langDir(question.sourceLang)} lang={speechTag(question.sourceLang)}>
                {question.text}
              </p>
              {question.status === "open" ? (
                <div className="row">
                  <button type="button" className="btn green" onClick={() => void mark(question.id, "answered")}>
                    Answered
                  </button>
                  <button type="button" className="btn ghost" onClick={() => void mark(question.id, "dismissed")}>
                    Dismiss
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
