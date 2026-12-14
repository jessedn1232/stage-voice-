export type TranscriptFormat = "txt" | "md" | "srt";

export interface TranscriptCue {
  at: number;
  text: string;
}

export function isTranscriptFormat(value: unknown): value is TranscriptFormat {
  return value === "txt" || value === "md" || value === "srt";
}

const VANISH_NOTE =
  "This transcript is kept in server memory only. It disappears when the room ends or the server restarts.";

function clock(ms: number): string {
  return `${new Date(ms).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

function srtClock(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

function summaryBlock(summary: readonly string[]): string {
  if (summary.length === 0) return "No spoken lines yet.";
  return summary.join(" ");
}

export function formatTranscript(input: {
  room: string;
  language: string;
  summary: readonly string[];
  lines: readonly TranscriptCue[];
  format: TranscriptFormat;
}): string {
  const summary = summaryBlock(input.summary);
  if (input.format === "srt") return formatSrt(summary, input.lines);
  if (input.format === "md") return formatMarkdown(input.room, input.language, summary, input.lines);
  return formatPlain(input.room, input.language, summary, input.lines);
}

function formatPlain(room: string, language: string, summary: string, lines: readonly TranscriptCue[]): string {
  const body = lines.length
    ? lines.map((line) => `[${clock(line.at)}] ${line.text}`).join("\n")
    : "(no lines)";
  return [
    `Vital Voice transcript — ${room}`,
    `Language: ${language}`,
    VANISH_NOTE,
    "",
    "Summary",
    summary,
    "",
    "Transcript",
    body,
    "",
  ].join("\n");
}

function formatMarkdown(room: string, language: string, summary: string, lines: readonly TranscriptCue[]): string {
  const body = lines.length
    ? lines.map((line) => `- **${clock(line.at)}** ${line.text}`).join("\n")
    : "_No spoken lines yet._";
  return [
    `# Vital Voice transcript`,
    "",
    `Room \`${room}\` · ${language}`,
    "",
    `> ${VANISH_NOTE}`,
    "",
    `## Summary`,
    "",
    summary,
    "",
    `## Transcript`,
    "",
    body,
    "",
  ].join("\n");
}

function formatSrt(summary: string, lines: readonly TranscriptCue[]): string {
  const lead = 4000;
  const origin = lines[0]?.at ?? 0;
  const cues: string[] = [];
  cues.push(`1\n${srtClock(0)} --> ${srtClock(lead)}\n${summary}`);
  lines.forEach((line, index) => {
    const start = lead + Math.max(0, line.at - origin);
    const nextAt = lines[index + 1]?.at;
    const gap = nextAt == null ? 4000 : Math.min(7000, Math.max(1500, nextAt - line.at));
    cues.push(`${index + 2}\n${srtClock(start)} --> ${srtClock(start + gap)}\n${line.text}`);
  });
  return `${cues.join("\n\n")}\n`;
}
