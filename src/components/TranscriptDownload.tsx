import { useState } from "react";
import { LANGS, languageOptionLabel } from "@shared/languages";

export function TranscriptDownload({ code }: { code: string }) {
  const [lang, setLang] = useState("original");
  const [format, setFormat] = useState<"txt" | "md" | "srt">("txt");
  const href = `/api/rooms/${encodeURIComponent(code)}/transcript?lang=${encodeURIComponent(lang)}&format=${format}`;

  return (
    <section className="transcript-box">
      <h2>Transcript</h2>
      <p className="pair-note">
        Transcripts stay in memory on this server. They vanish if the room ends or the server restarts.
      </p>
      <div className="row">
        <label className="device">
          <span>Language</span>
          <select data-testid="transcript-lang" value={lang} onChange={(event) => setLang(event.target.value)}>
            <option value="original">Original language</option>
            {LANGS.map((item) => (
              <option key={item.code} value={item.code}>
                {languageOptionLabel(item.code)}
              </option>
            ))}
          </select>
        </label>
        <label className="device">
          <span>File</span>
          <select
            data-testid="transcript-format"
            value={format}
            onChange={(event) => setFormat(event.target.value as "txt" | "md" | "srt")}
          >
            <option value="txt">.txt</option>
            <option value="md">.md</option>
            <option value="srt">.srt</option>
          </select>
        </label>
      </div>
      <a className="btn ghost" href={href} data-testid="transcript-download">
        Download transcript
      </a>
    </section>
  );
}
