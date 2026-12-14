import { describe, expect, it } from "vitest";
import { formatTranscript } from "../shared/transcript";

const lines = [
  { at: Date.parse("2026-05-01T10:00:00.000Z"), text: "Welcome to Vital Health." },
  { at: Date.parse("2026-05-01T10:00:04.000Z"), text: "This is Vital Sense." },
];

describe("transcript files", () => {
  it("puts the summary and the vanish note at the top of a text file", () => {
    const file = formatTranscript({
      room: "vital-team",
      language: "English",
      summary: ["Welcome to Vital Health."],
      lines,
      format: "txt",
    });
    expect(file.startsWith("Vital Voice transcript — vital-team")).toBe(true);
    expect(file.indexOf("Summary")).toBeLessThan(file.indexOf("Welcome to Vital Health."));
    expect(file).toContain("disappears when the room ends or the server restarts");
    expect(file).toContain("[2026-05-01 10:00:00 UTC] Welcome to Vital Health.");
    expect(file).toContain("This is Vital Sense.");
  });

  it("writes markdown and an srt cue list", () => {
    const markdown = formatTranscript({
      room: "vital-team",
      language: "Magyar",
      summary: ["Üdvözöljük."],
      lines,
      format: "md",
    });
    expect(markdown).toContain("# Vital Voice transcript");
    expect(markdown).toContain("## Summary");
    expect(markdown).toContain("Üdvözöljük.");

    const srt = formatTranscript({
      room: "vital-team",
      language: "English",
      summary: ["Welcome to Vital Health."],
      lines,
      format: "srt",
    });
    expect(srt).toContain("1\n00:00:00,000 --> 00:00:04,000\nWelcome to Vital Health.");
    expect(srt).toContain("2\n");
    expect(srt).toContain("This is Vital Sense.");
  });
});
