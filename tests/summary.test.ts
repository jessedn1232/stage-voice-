import { describe, expect, it } from "vitest";
import { selectKeySentences } from "../shared/summary";

describe("extractive summary", () => {
  it("keeps a short session as the summary", () => {
    expect(selectKeySentences(["Thank you.", "Welcome."], 3)).toEqual(["Thank you.", "Welcome."]);
    expect(selectKeySentences([], 3)).toEqual([]);
  });

  it("prefers a repeated point and keeps original order", () => {
    const lines = [
      "The doors are open.",
      "Vital Sense helps Diamond members every day.",
      "Please sit down.",
      "Vital Sense helps Diamond members every day.",
      "The lights are bright.",
    ];
    const summary = selectKeySentences(lines, 2);
    expect(summary).toContain("Vital Sense helps Diamond members every day.");
    expect(summary.length).toBeLessThanOrEqual(2);
    const first = lines.indexOf(summary[0]);
    const second = summary[1] ? lines.indexOf(summary[1]) : first;
    expect(second).toBeGreaterThanOrEqual(first);
  });
});
