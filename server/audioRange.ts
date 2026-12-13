export interface ByteRange {
  start: number;
  end: number;
}

/** Parse a single `Range: bytes=` header. Null means send the whole file. */
export function parseByteRange(header: string | undefined, size: number): ByteRange | null | "invalid" {
  if (!header) return null;
  const value = header.trim();
  if (!value.toLowerCase().startsWith("bytes=")) return "invalid";
  const spec = value.slice("bytes=".length).split(",")[0]?.trim() ?? "";
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || size <= 0) return "invalid";
  const [, startRaw, endRaw] = match;
  if (startRaw === "" && endRaw === "") return "invalid";
  if (startRaw === "") {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }
  const start = Number(startRaw);
  if (!Number.isFinite(start) || start < 0 || start >= size) return "invalid";
  const end = endRaw === "" ? size - 1 : Number(endRaw);
  if (!Number.isFinite(end) || end < start) return "invalid";
  return { start, end: Math.min(end, size - 1) };
}
