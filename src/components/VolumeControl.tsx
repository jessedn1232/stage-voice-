export function VolumeControl({
  volume,
  muted,
  showSlider,
  onVolume,
  onMuted,
}: {
  volume: number;
  muted: boolean;
  showSlider: boolean;
  onVolume: (volume: number) => void;
  onMuted: (muted: boolean) => void;
}) {
  return (
    <div className="volume-controls">
      <button
        type="button"
        className={muted ? "btn ghost" : "btn green"}
        data-testid="mute-toggle"
        aria-pressed={muted}
        aria-label={muted ? "Unmute translated voice" : "Mute translated voice"}
        onClick={() => onMuted(!muted)}
      >
        {muted ? "Unmute" : "Mute"}
      </button>
      {showSlider ? (
        <label className="volume">
          <span>Volume</span>
          <input
            data-testid="volume"
            type="range"
            min={0}
            max={100}
            step={1}
            value={volume}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={volume}
            aria-valuetext={muted ? `Muted, slider at ${volume}%` : `${volume}%`}
            onChange={(event) => {
              const next = Number(event.target.value);
              onVolume(next);
              if (muted && next > 0) onMuted(false);
            }}
          />
          <strong data-testid="volume-readout">{muted ? "Muted" : `${volume}%`}</strong>
        </label>
      ) : (
        <p className="pair-note" data-testid="volume-ios-note">
          This browser uses the phone volume buttons. Mute still works here.
        </p>
      )}
    </div>
  );
}
