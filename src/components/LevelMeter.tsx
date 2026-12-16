export function LevelMeter({ level, className }: { level: number; className?: string }) {
  return (
    <div className={className ? `meter ${className}` : "meter"} aria-hidden>
      {Array.from({ length: 12 }, (_, index) => {
        const lit = level > (index + 1) / 14;
        return <span key={index} className={lit ? "on" : ""} style={{ height: `${32 + ((index * 19) % 68)}%` }} />;
      })}
    </div>
  );
}
