// Guards the playback clock across hold / release / flush (a Web Audio stand-in, no sound).
import assert from "node:assert";
import { test, vi } from "vitest";
import { AudioPlayer } from "./audioPlayback.ts";

class FakeContext {
  state: "running" | "suspended" = "running";
  currentTime = 0;
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  resume() { this.state = "running"; return Promise.resolve(); }
  close() { return Promise.resolve(); }
  createMediaStreamDestination() { return { stream: {} }; }
  createAnalyser() { return { fftSize: 0, frequencyBinCount: 8, smoothingTimeConstant: 0 }; }
  createBuffer(_c: number, n: number, rate: number) { return { duration: n / rate, getChannelData: () => new Float32Array(n) }; }
  createGain() {
    return { connect: vi.fn(), gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn() } };
  }
  createBiquadFilter() { return { type: "", frequency: { value: 0 }, connect() {} }; }
  sources: { to: unknown[]; startAt?: number; stopAt?: number }[] = [];
  createBufferSource() {
    const src = { to: [] as unknown[], startAt: undefined as number | undefined, stopAt: undefined as number | undefined, buffer: null, onended: null,
      connect(n: unknown) { src.to.push(n); }, start(t: number) { src.startAt = t; }, stop(t?: number) { src.stopAt = t; } };
    this.sources.push(src);
    return src;
  }
}
const g = globalThis as Record<string, unknown>;
g.AudioContext = FakeContext;
g.document = { createElement: () => ({ setAttribute() {}, style: {}, play: () => Promise.resolve() }), body: { appendChild() {} } };

test("flush over a held reply leaves the clock running, not suspended until the next reply", () => {
  const p = new AudioPlayer();
  p.play(new Float32Array(2400), 0);
  const ctx = (p as unknown as { ctx: FakeContext }).ctx;
  vi.useFakeTimers();
  p.hold();
  vi.advanceTimersByTime(11);
  vi.useRealTimers();
  assert.equal(ctx.state, "suspended");
  p.flush(1);
  assert.equal(ctx.state, "running");
  assert.equal(p.playing(), false);
  p.hold(); p.release();
  assert.equal(ctx.state, "running");
});

test("each chunk stops exactly at its end, goes through the DC block, and ahead() counts what is left", () => {
  const p = new AudioPlayer();
  p.play(new Float32Array(24000), 0);
  p.play(new Float32Array(12000), 0);
  const ctx = (p as unknown as { ctx: FakeContext; dcBlock: unknown }).ctx;
  const [a, b] = ctx.sources;
  assert.equal(a!.startAt, 0.075);
  assert.equal(a!.stopAt, 1.075);
  assert.equal(b!.startAt, a!.stopAt);
  assert.equal(b!.stopAt, 1.575);
  const envelope = a!.to[0] as ReturnType<FakeContext["createGain"]>;
  assert.equal(b!.to[0], envelope);
  assert.equal(envelope.connect.mock.calls[0]![0], (p as unknown as { dcBlock: unknown }).dcBlock);
  assert.equal(envelope.gain.cancelScheduledValues.mock.calls.length, 1);
  ctx.currentTime = 0.575;
  assert.ok(Math.abs(p.ahead() - 1) < 1e-6); // the queued half plus the running one
  p.flush(1);
  assert.equal(p.ahead(), 0);
  assert.equal(a!.stopAt, ctx.currentTime + 0.007);
});

test("a chunk arriving 12ms before the queue ends plays without an inserted gap", () => {
  const p = new AudioPlayer();
  p.play(new Float32Array(2400), 0);
  const { ctx } = p as unknown as { ctx: FakeContext };
  ctx.currentTime = ctx.sources[0]!.stopAt! - 0.012;
  p.play(new Float32Array(2400), 0);
  assert.equal(ctx.sources[1]!.startAt, ctx.sources[0]!.stopAt);
  ctx.currentTime = 0.5;
  assert.equal(p.play(new Float32Array(2400), 0)?.startAt, 0.65);
  ctx.currentTime = 2;
  assert.equal(p.play(new Float32Array(2400), 0)?.startAt, 2.075);
});

test("a cut fades to zero and unmutes only at the next valid chunk", () => {
  const p = new AudioPlayer();
  p.play(new Float32Array(24000), 0);
  const { ctx, volume } = p as unknown as { ctx: FakeContext; volume: ReturnType<FakeContext["createGain"]> };
  ctx.currentTime = 0.3;
  p.flush(1);
  assert.deepEqual(volume.gain.linearRampToValueAtTime.mock.calls.at(-1), [0, 0.306]);
  assert.equal(p.play(new Float32Array(480), 0), undefined);
  assert.deepEqual(volume.gain.setValueAtTime.mock.calls.at(-1), [1, 0.3]);
  const next = p.play(new Float32Array(480), 1);
  assert.deepEqual(volume.gain.setValueAtTime.mock.calls.at(-1), [1, next!.startAt]);
});

test("a quick release cancels the pending suspension", () => {
  vi.useFakeTimers();
  try {
    const p = new AudioPlayer();
    p.play(new Float32Array(2400), 0);
    const { ctx } = p as unknown as { ctx: FakeContext };
    p.hold(); p.release();
    vi.advanceTimersByTime(30);
    assert.equal(ctx.state, "running");
  } finally { vi.useRealTimers(); }
});
