// Energy-based voice activity detection for the remote loop: the phone streams
// raw Float32 PCM (16 kHz mono), and this finds speech spans the way Local
// Voice does — an adaptive threshold over the room's noise floor plus a
// trailing-silence hangover that ends a turn. Pure and dependency-free, so
// tests run without audio hardware.

export interface VadOptions {
  /** Frame size in samples (320 = 20 ms at 16 kHz). */
  frameSamples?: number;
  /** Absolute RMS floor a frame must exceed to count as speech. */
  speechFloor?: number;
  /** A speech frame must also be this many times the running noise floor. */
  noiseFactor?: number;
  /** ms of continuous speech frames before speech starts. */
  attackMs?: number;
  /** ms below the (lowered) threshold before an utterance ends. */
  redemptionMs?: number;
  /** Spans shorter than this are not speech (a cough, a tap on the table). */
  minSpeechMs?: number;
  /** Hard cap: a longer utterance ends forced (60 s matches /voice/stt). */
  maxUtteranceSamples?: number;
  /** Pre-roll kept before speech starts, in samples (500 ms). The start fires
   *  at the minimum span, so a generous preroll keeps the whole onset — a short
   *  "Guten Tag" must not lose its first syllables. */
  prerollSamples?: number;
}

export type VadEvent =
  | { type: "speech_start" }
  | { type: "speech_end"; samples: Float32Array; ms: number };

const RATE = 16_000;
const DEFAULTS: Required<VadOptions> = {
  frameSamples: 320,
  speechFloor: 0.012,
  noiseFactor: 4,
  attackMs: 100,
  redemptionMs: 550,
  minSpeechMs: 250,
  maxUtteranceSamples: 60 * RATE,
  prerollSamples: 8_000,
};

export class EnergyVad {
  private readonly o: Required<VadOptions>;
  private floor = 0.004;
  private carry: number[] = [];
  private preroll: number[] = [];
  private utterance: number[] = [];
  private aboveMs = 0;
  private belowMs = 0;
  private speaking = false;
  private speechMs = 0;

  constructor(opts: VadOptions = {}) {
    this.o = { ...DEFAULTS, ...opts };
  }

  /** Drop anything half-heard (mute, a PTT release without speech, reconnect). */
  reset() {
    this.carry = [];
    this.preroll = [];
    this.utterance = [];
    this.aboveMs = 0;
    this.belowMs = 0;
    this.speaking = false;
    this.speechMs = 0;
  }

  /** Close a running utterance now (push-to-talk release). */
  forceEnd(): VadEvent[] {
    if (!this.speaking) return [];
    return this.end();
  }

  feed(samples: Float32Array): VadEvent[] {
    const out: VadEvent[] = [];
    for (let i = 0; i < samples.length; i++) this.carry.push(samples[i]!);
    const fs = this.o.frameSamples;
    let used = 0;
    while (this.carry.length - used >= fs) {
      const frame = this.carry.slice(used, used + fs);
      used += fs;
      let sum = 0;
      for (const v of frame) sum += v * v;
      const rms = Math.sqrt(sum / fs);
      const frameMs = (fs / RATE) * 1000;
      const thr = Math.max(this.o.speechFloor, this.floor * this.o.noiseFactor);
      if (!this.speaking) {
        if (rms < thr * 0.6) this.floor = this.floor * 0.92 + rms * 0.08;
        this.preroll.push(...frame);
        if (this.preroll.length > this.o.prerollSamples) this.preroll.splice(0, this.preroll.length - this.o.prerollSamples);
        if (rms >= thr) {
          this.aboveMs += frameMs;
          // Start only once the span could be speech at all: a cough (below the
          // minimum) never begins an utterance, so it cannot barge in either.
          if (this.aboveMs >= Math.max(this.o.attackMs, this.o.minSpeechMs)) {
            this.speaking = true;
            this.belowMs = 0;
            this.speechMs = this.aboveMs;
            // The current frame is already the preroll's last one — no doubling.
            this.utterance = [...this.preroll];
            out.push({ type: "speech_start" });
          }
        } else {
          this.aboveMs = 0;
        }
      } else {
        this.utterance.push(...frame);
        // Only above-threshold frames count as speech: the trailing silence is
        // hangover, not content, and a cough must stay below the minimum span.
        if (rms >= thr) this.speechMs += frameMs;
        if (rms < thr * 0.6) this.belowMs += frameMs;
        else this.belowMs = 0;
        // The cap fires even during continuous speech, not only in silence.
        if (this.belowMs >= this.o.redemptionMs || this.utterance.length >= this.o.maxUtteranceSamples) {
          out.push(...this.end());
        }
      }
    }
    this.carry = this.carry.slice(used);
    return out;
  }

  private end(): VadEvent[] {
    const ms = this.speechMs;
    const samples = new Float32Array(this.utterance);
    this.speaking = false;
    this.aboveMs = 0;
    this.belowMs = 0;
    this.speechMs = 0;
    this.utterance = [];
    this.preroll = [];
    if (ms < this.o.minSpeechMs) return [];
    return [{ type: "speech_end", samples, ms }];
  }
}