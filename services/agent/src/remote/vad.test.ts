// Energy-VAD: speech spans, the hangover end, the minimum span, forced end.
import { describe, expect, it } from "vitest";
import { EnergyVad } from "./vad.js";

const RATE = 16_000;
const sine = (seconds: number, amp = 0.2) => {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * 220 * i) / RATE);
  return out;
};
const quiet = (seconds: number) => new Float32Array(Math.round(seconds * RATE));

describe("EnergyVad", () => {
  it("finds speech after the attack and ends it after the redemption silence", () => {
    const vad = new EnergyVad();
    const events: string[] = [];
    let utterance: Float32Array | null = null;
    const feed = (samples: Float32Array) => {
      for (const ev of vad.feed(samples)) {
        if (ev.type === "speech_start") events.push("start");
        else { events.push("end"); utterance = ev.samples; }
      }
    };
    feed(quiet(0.5)); // room noise only, no event
    feed(sine(1.0)); // a second of speech starts within ~100 ms
    expect(events).toEqual(["start"]);
    feed(quiet(0.7)); // 700 ms of silence is past the 550 ms redemption
    expect(events).toEqual(["start", "end"]);
    // Pre-roll plus the whole span survives into the utterance.
    expect(utterance!.length).toBeGreaterThan(RATE * 0.9);
  });

  it("ignores spans shorter than the minimum speech", () => {
    const vad = new EnergyVad();
    const events: string[] = [];
    for (const ev of vad.feed(sine(0.15))) events.push(ev.type); // 150 ms < 250 ms
    for (const ev of vad.feed(quiet(0.8))) events.push(ev.type);
    expect(events).toEqual([]);
  });

  it("forceEnd closes a running utterance (push-to-talk release)", () => {
    const vad = new EnergyVad();
    vad.feed(sine(0.6));
    const evs = vad.forceEnd();
    expect(evs).toHaveLength(1);
    expect(evs[0]!.type).toBe("speech_end");
    expect(vad.forceEnd()).toHaveLength(0);
  });

  it("reset drops a half-heard utterance", () => {
    const vad = new EnergyVad();
    vad.feed(sine(0.6));
    vad.reset();
    expect(vad.feed(quiet(0.8))).toHaveLength(0);
  });

  it("caps an utterance at 60 s; the loud remainder starts as its own", () => {
    const vad = new EnergyVad();
    const events: string[] = [];
    for (const ev of vad.feed(sine(61))) events.push(ev.type === "speech_start" ? "start" : "end");
    // The cap ends the first 60 s; the remainder begins a second utterance
    // instead of being dropped, so nothing of a long monologue is lost.
    expect(events).toEqual(["start", "end", "start"]);
  });
});