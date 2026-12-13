import { unlockAudioSync } from "../lib/speaker";

export function VoiceControls({
  enabled,
  rate,
  onEnabled,
  onRate,
}: {
  enabled: boolean;
  rate: number;
  onEnabled: (enabled: boolean) => void;
  onRate: (rate: number) => void;
}) {
  return (
    <div className="voice-controls">
      <button
        type="button"
        className={enabled ? "btn amber" : "btn ghost"}
        data-testid="voice-toggle"
        aria-pressed={enabled}
        onClick={() => {
          unlockAudioSync();
          onEnabled(!enabled);
        }}
      >
        {enabled ? "AI Voice ON" : "Captions only"}
      </button>
      <label className="speed">
        <span>Speed</span>
        <input
          data-testid="speed"
          type="range"
          min={0.9}
          max={1.25}
          step={0.05}
          value={rate}
          aria-valuetext={`${rate.toFixed(2)} times`}
          onChange={(event) => onRate(Number(event.target.value))}
        />
        <strong>{rate.toFixed(2)}×</strong>
      </label>
    </div>
  );
}
