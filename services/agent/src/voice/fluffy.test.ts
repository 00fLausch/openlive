// The Fluffy TTS client: PCM16→Float32 conversion and the stream→buffered
// fallback. The HTTP side is stubbed; no server, no network.
import { afterEach, describe, expect, it, vi } from "vitest";
import { pcm16ToFloat32, fluffySpeak, fluffyVoices } from "./fluffy.js";

describe("pcm16ToFloat32", () => {
  it("converts little-endian PCM16 to samples", () => {
    const bytes = new Uint8Array([0x00, 0x40, 0x00, 0xc0, 0x00, 0x80]); // 0.5, -0.5, -1
    expect(Array.from(pcm16ToFloat32(bytes))).toEqual([0.5, -0.5, -1]);
  });

  it("drops a trailing half sample", () => {
    const odd = new Uint8Array([1, 2, 3, 4, 5]);
    expect(pcm16ToFloat32(odd).length).toBe(2);
  });
});

describe("fluffySpeak", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.OPENLIVE_FLUFFY_KEY;
  });

  it("carries split PCM16 samples across arbitrary HTTP chunks", async () => {
    process.env.OPENLIVE_FLUFFY_KEY = "fts_test";
    const source = new ReadableStream<Uint8Array>({
      start(c) {
        for (const part of [[0], [64, 0, 192, 0], [128], [1, 0]]) c.enqueue(new Uint8Array(part));
        c.close();
      },
    });
    vi.stubGlobal("fetch", async () => new Response(source));
    const samples: number[] = [];
    const job = fluffySpeak("Test", { onChunk: c => samples.push(...pcm16ToFloat32(c)) });
    await job.started; await job.done;
    expect(samples).toEqual([0.5, -0.5, -1, 1 / 32768]);
  });

  it("falls back to the buffered endpoint when the format is not streamable", async () => {
    process.env.OPENLIVE_FLUFFY_KEY = "fts_test";
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(String(url));
      if (String(url).endsWith("/tts/stream")) return new Response("format_not_streamable", { status: 422 });
      return new Response(new Uint8Array([0, 1, 2, 3]), { status: 200 });
    }));
    const chunks: number[] = [];
    const job = fluffySpeak("Hallo", { onChunk: (c) => chunks.push(c.length) });
    const rate = await job.started;
    await job.done;
    expect(rate).toBe(24000);
    expect(urls.some((u) => u.endsWith("/api/v1/tts/stream"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/api/v1/tts"))).toBe(true);
    expect(chunks).toEqual([4]);
  });

  it("sends the Bearer key and no engine or model fields", async () => {
    process.env.OPENLIVE_FLUFFY_KEY = "fts_test";
    let body: Record<string, unknown> | null = null;
    let auth: string | null = null;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      auth = (init.headers as Headers).get("authorization");
      body = JSON.parse(String(init.body));
      return new Response(new Uint8Array(0), { status: 200 });
    }));
    const job = fluffySpeak("Hallo", { lang: "de", onChunk: () => {} });
    await job.started;
    await job.done;
    expect(auth).toBe("Bearer fts_test");
    expect(body).toMatchObject({ text: "Hallo", language: "de" });
    // The server forbids per-call model selection — the client must never send it.
    expect(body).not.toHaveProperty("engine");
    expect(body).not.toHaveProperty("model");
    expect(body).not.toHaveProperty("voice_id");
  });

  it("sends voice_id when a voice is chosen, and never engine or model fields", async () => {
    process.env.OPENLIVE_FLUFFY_KEY = "fts_test";
    let body: Record<string, unknown> | null = null;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return new Response(new Uint8Array(0), { status: 200 });
    }));
    const job = fluffySpeak("Hallo", { lang: "de", voice: "voice_99b20fcb1e", onChunk: () => {} });
    await job.started;
    await job.done;
    expect(body).toMatchObject({ text: "Hallo", language: "de", voice_id: "voice_99b20fcb1e" });
    expect(body).not.toHaveProperty("engine_id");
    expect(body).not.toHaveProperty("model");
  });

  it("lists the server's voices with the engines they speak with", async () => {
    process.env.OPENLIVE_FLUFFY_KEY = "fts_test";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ voices: [
      { id: "v1", name: "Bimmi", language: "de", kind: "reference", compatible: [{ engine_id: "omnivoice", variant_id: "base" }, { engine_id: "kitten", variant_id: null }] },
    ] })));
    expect(await fluffyVoices()).toEqual([{
      id: "v1", name: "Bimmi", language: "de", kind: "reference",
      compatible: [{ engine_id: "omnivoice", variant_id: "base" }, { engine_id: "kitten", variant_id: null }],
    }]);
  });
});