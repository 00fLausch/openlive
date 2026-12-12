// Fluffy TTS: the user's central local TTS server (Fluffy TTS, 127.0.0.1:7870).
// OpenLive sends no engine, model, backend, device or runtime fields per call —
// the server forbids them (422 selection_field_forbidden) and follows its own
// global selection (GUI or Python Tracker): whatever the user picked there
// (e.g. OmniVoice) is what speaks here. Voice and preset stay with the server
// too; a call only carries text, language and speed.
//
// Config lives in the agent's gitignored .env (read at boot by loadEnv):
//   OPENLIVE_FLUFFY_URL  default http://127.0.0.1:7870
//   OPENLIVE_FLUFFY_KEY  Bearer key with the `synth` scope (fts_…)

export const FLUFFY_ENGINE_ID = "fluffy";
export const FLUFFY_DEFAULT_URL = "http://127.0.0.1:7870";
/** The rate Fluffy resamples its output to; 24 kHz is OmniVoice's native rate. */
export const FLUFFY_SAMPLE_RATE = 24_000;

export const fluffyBaseUrl = () => (process.env.OPENLIVE_FLUFFY_URL?.trim() || FLUFFY_DEFAULT_URL).replace(/\/+$/, "");
export const fluffyKey = () => process.env.OPENLIVE_FLUFFY_KEY?.trim() || "";
export const fluffyConfigured = () => fluffyKey() !== "";

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const key = fluffyKey();
  if (key) headers.set("Authorization", `Bearer ${key}`);
  return await fetch(`${fluffyBaseUrl()}${path}`, { ...init, headers });
}

export interface FluffySelection {
  engine_id?: string; variant_id?: string; profile_id?: string; preset_id?: string;
  default_voice_id?: string | null; revision?: number; updated_at?: string;
}
export interface FluffyStatus {
  reachable: boolean; version?: string; selected?: FluffySelection | null;
  loaded?: string[]; load_error?: string | null; error?: string;
}

let statusCache: { at: number; value: FluffyStatus } | null = null;
/** GET /api/v1/status, cached 5 s so a down server costs one probe, not every poll. */
export async function fluffyStatus(maxAgeMs = 5_000): Promise<FluffyStatus> {
  if (!fluffyConfigured()) return { reachable: false, error: "not configured: set OPENLIVE_FLUFFY_KEY" };
  if (statusCache && Date.now() - statusCache.at < maxAgeMs) return statusCache.value;
  let value: FluffyStatus;
  try {
    const res = await api("/api/v1/status", { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) value = { reachable: true, error: `status HTTP ${res.status}` };
    else {
      const j = await res.json() as { selected?: FluffySelection; loaded?: string[]; load_error?: string | null; version?: string };
      value = { reachable: true, version: j.version, selected: j.selected ?? null, loaded: j.loaded ?? [], load_error: j.load_error ?? null };
    }
  } catch (e) {
    value = { reachable: false, error: String((e as Error)?.message ?? e) };
  }
  statusCache = { at: Date.now(), value };
  return value;
}

/** PCM16-LE mono bytes as Float32 samples (a half sample at the end is dropped;
 *  a stream chunk need not be aligned or even). Pure, O(n). */
export function pcm16ToFloat32(pcm16: Uint8Array): Float32Array {
  const n = pcm16.byteLength & ~1;
  const buf = new ArrayBuffer(n);
  new Uint8Array(buf).set(pcm16.subarray(0, n));
  const i16 = new Int16Array(buf);
  const f32 = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) f32[i] = i16[i]! / 32768;
  return f32;
}

export interface FluffyJob { started: Promise<number>; done: Promise<void>; cancel(): void }

/** Speaks `text` through Fluffy TTS as PCM16-LE mono chunks, streamed as they
 *  arrive. /tts/stream first (chunked, starts early); a format the server
 *  cannot stream (422) falls back to /tts (buffered). `started` resolves with
 *  the sample rate once audio is on its way; `done` settles when the stream
 *  ends; `cancel` stops it (the client going away cancels the server job too). */
export function fluffySpeak(
  text: string,
  opts: { lang?: string; speed?: number; sampleRate?: number; onChunk: (pcm16: Uint8Array) => void; signal?: AbortSignal },
): FluffyJob {
  const ctrl = new AbortController();
  if (opts.signal) {
    if (opts.signal.aborted) ctrl.abort();
    else opts.signal.addEventListener("abort", () => ctrl.abort(), { once: true });
  }
  let started!: (rate: number) => void;
  let startedFail!: (e: unknown) => void;
  const startedP = new Promise<number>((res, rej) => { started = res; startedFail = rej; });
  const rate = opts.sampleRate ?? FLUFFY_SAMPLE_RATE;
  const body = JSON.stringify({
    text,
    speed: opts.speed ?? 1,
    ...(opts.lang ? { language: opts.lang } : {}),
    output: { format: "pcm", sample_rate: rate, channels: 1 },
    delivery: { mode: "return" },
  });
  const send = (path: string) =>
    api(path, { method: "POST", body, headers: { "content-type": "application/json" }, signal: ctrl.signal });
  const done = (async () => {
    let res: Response;
    try {
      res = await send("/api/v1/tts/stream");
      if (res.status === 422) res = await send("/api/v1/tts"); // format_not_streamable
    } catch (e) {
      startedFail(e);
      throw e;
    }
    if (!res.ok || !res.body) {
      let msg = `tts HTTP ${res.status}`;
      try { msg += `: ${(await res.text()).slice(0, 300)}`; } catch { /* */ }
      startedFail(new Error(msg));
      throw new Error(msg);
    }
    started(rate);
    const reader = res.body.getReader();
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      if (value && value.byteLength) opts.onChunk(new Uint8Array(value, value.byteOffset, value.byteLength));
    }
  })();
  return { started: startedP, done, cancel: () => ctrl.abort() };
}