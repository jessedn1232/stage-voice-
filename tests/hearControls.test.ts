import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HearLanguage } from "../src/components/HearLanguage";
import { VolumeControl } from "../src/components/VolumeControl";

describe("hear in my language", () => {
  it("offers the six languages as large choices and says the voice is translated only", () => {
    const html = renderToStaticMarkup(
      createElement(HearLanguage, {
        value: "fr",
        sourceLang: "en",
        roomDefault: "hu",
        onChange: () => undefined,
      }),
    );
    expect(html).toContain("Hear in my language");
    expect(html).toContain('data-testid="hear-search"');
    expect(html).toContain("Italiano");
    expect(html).toContain("العربية");
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("English");
    expect(html).toContain("Magyar");
    expect(html).toContain("Français");
    expect(html).toContain("Español");
    expect(html).toContain("Deutsch");
    expect(html).toContain("Română");
    expect(html).toContain('data-testid="hear-fr"');
    expect(html).toContain('class="hear on"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("You hear only the translated voice in Français. Never the original.");
    expect(html).not.toContain("Speaker is already using this language.");
    expect(html).toContain("The room is broadcasting Magyar. Your headphones stay on Français.");
  });

  it("notes when the chosen language is the one the speaker is using", () => {
    const html = renderToStaticMarkup(
      createElement(HearLanguage, {
        value: "en",
        sourceLang: "en",
        roomDefault: "hu",
        onChange: () => undefined,
      }),
    );
    expect(html).toContain("Speaker is already using this language.");
    expect(html).not.toContain("Never the original.");
    expect(html).toContain('data-testid="hear-language"');
    expect(html).toContain("English");
  });
});

describe("translated voice volume", () => {
  it("renders a 0–100 slider and a mute toggle", () => {
    const html = renderToStaticMarkup(
      createElement(VolumeControl, {
        volume: 70,
        muted: false,
        showSlider: true,
        onVolume: () => undefined,
        onMuted: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="volume"');
    expect(html).toContain('min="0"');
    expect(html).toContain('max="100"');
    expect(html).toContain('value="70"');
    expect(html).toContain(">70%</strong>");
    expect(html).toContain("Mute");
    expect(html).toContain('aria-pressed="false"');
  });

  it("keeps mute and hides the slider when iOS cannot honor element volume", () => {
    const html = renderToStaticMarkup(
      createElement(VolumeControl, {
        volume: 70,
        muted: true,
        showSlider: false,
        onVolume: () => undefined,
        onMuted: () => undefined,
      }),
    );
    expect(html).not.toContain('data-testid="volume"');
    expect(html).toContain("Unmute");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Mute still works here.");
  });
});
