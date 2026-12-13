import type { AddressInfo } from "node:net";
import { describe, expect, it, afterAll, beforeAll } from "vitest";
import { createApp } from "../server/app";
import { parseByteRange } from "../server/audioRange";

describe("audio byte ranges", () => {
  it("parses open, closed, and suffix ranges", () => {
    expect(parseByteRange(undefined, 10)).toBeNull();
    expect(parseByteRange("bytes=0-3", 10)).toEqual({ start: 0, end: 3 });
    expect(parseByteRange("bytes=4-", 10)).toEqual({ start: 4, end: 9 });
    expect(parseByteRange("bytes=-4", 10)).toEqual({ start: 6, end: 9 });
    expect(parseByteRange("bytes=10-12", 10)).toBe("invalid");
    expect(parseByteRange("bytes=3-1", 10)).toBe("invalid");
  });
});

describe("audio endpoint", () => {
  const bytes = Buffer.from("0123456789abcdef");
  const app = createApp({
    env: {},
    freeProviders: true,
    translateFree: async () => ({ text: "Sziasztok.", engine: "google" }),
    freeSpeak: async () => ({ engine: "edge", audio: bytes }),
  });
  let base = "";

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      app.server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = app.server.address() as AddressInfo;
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it("serves the whole file and Safari byte ranges", async () => {
    const created = await fetch(`${base}/api/interpret`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Hello Vital Health.", sourceLang: "en", targetLang: "hu" }),
    });
    const body = (await created.json()) as { segment: { audioUrl: string } };
    const url = `${base}${body.segment.audioUrl}`;

    const full = await fetch(url);
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toContain("audio/mpeg");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(full.headers.get("content-length")).toBe(String(bytes.length));
    expect(Buffer.from(await full.arrayBuffer()).equals(bytes)).toBe(true);

    const partial = await fetch(url, { headers: { Range: "bytes=0-3" } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe(`bytes 0-3/${bytes.length}`);
    expect(partial.headers.get("content-length")).toBe("4");
    expect(Buffer.from(await partial.arrayBuffer()).toString()).toBe("0123");

    const again = await fetch(url, { headers: { Range: "bytes=4-" } });
    expect(again.status).toBe(206);
    expect(Buffer.from(await again.arrayBuffer()).toString()).toBe("456789abcdef");
  });
});
