// Match the mic against recently scheduled speech, including delayed Bluetooth
// output. Only a coarse mono copy is needed. No microphone audio leaves here.
const RATE = 4000;
const FRAME = 128; // 32 ms of 16 kHz Silero input, reduced 4:1
const WINDOW = 2 * FRAME;
// Bluetooth sinks delay playback by up to a few hundred ms on top of the
// browser's own output latency; 1.6 s covers them without a huge search.
const HISTORY = Math.round(1.6 * RATE) + WINDOW;
// Most of the mic signal must be explained by playback. 0.7 still lets clearly
// audible double-talk through as an interruption (the test case sits near 0.63)
// but tolerates the colouring a phone speaker and Bluetooth add to its own echo.
const ECHO_CORRELATION = 0.7;

export class EchoReference {
  private parts: { start: number; samples: Float32Array }[] = [];
  private mic = new Float32Array(WINDOW);
  private reference = new Float32Array(HISTORY);

  get active() { return this.parts.length > 0; }

  schedule(audio: Float32Array, rate: number, at: number, now: number) {
    this.prune(now);
    const start = Math.round(at * RATE);
    const n = Math.round((at + audio.length / rate) * RATE) - start;
    if (!n) return;
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const first = Math.floor(i * rate / RATE);
      const end = Math.min(audio.length, Math.floor((i + 1) * rate / RATE));
      let sum = 0;
      for (let j = first; j < end; j++) sum += audio[j]!;
      samples[i] = sum / Math.max(1, end - first);
    }
    this.parts.push({ start, samples });
  }

  private prune(now: number) {
    const cutoff = Math.round(now * RATE) - HISTORY;
    while (this.parts.length && this.parts[0]!.start + this.parts[0]!.samples.length <= cutoff) this.parts.shift();
  }

  // Keep the part already on its way to the mic, never the cancelled future.
  cut(now: number) {
    this.prune(now);
    const stop = Math.round(now * RATE);
    this.parts = this.parts.filter(p => p.start < stop);
    const last = this.parts.at(-1);
    if (last) last.samples = last.samples.slice(0, stop - last.start);
    this.mic.fill(0);
  }

  matches(frame: Float32Array, now: number): boolean {
    if (frame.length !== FRAME * 4) return false;
    this.prune(now);
    const mic = this.mic, ref = this.reference;
    mic.copyWithin(0, FRAME);
    for (let i = 0; i < FRAME; i++) {
      const j = i * 4;
      mic[i + FRAME] = (frame[j]! + frame[j+1]! + frame[j+2]! + frame[j+3]!) * 0.25;
    }
    if (!this.parts.length) return false;
    const end = Math.round(now * RATE), start = end - HISTORY;
    ref.fill(0);
    for (const part of this.parts) {
      if (part.start >= end) break;
      ref.set(part.samples.subarray(Math.max(0, start - part.start), end - part.start), Math.max(0, part.start - start));
    }
    // Normalised correlation tolerates volume, polarity and unknown delay.
    // Subtract DC from both sides (the playback high-pass removes it too).
    let sum = 0, power = 0, rs = 0, rp = 0;
    for (let i = 0; i < WINDOW; i++) {
      sum += mic[i]!; power += mic[i]! ** 2;
      rs += ref[i]!; rp += ref[i]! ** 2;
    }
    power -= sum * sum / WINDOW;
    if (power < WINDOW * 1e-7) return false;
    for (let offset = 0; offset <= HISTORY - WINDOW; offset++) {
      const energy = rp - rs * rs / WINDOW;
      if (energy > WINDOW * 1e-6) {
        let dot = -sum * rs / WINDOW;
        for (let i = 0; i < WINDOW; i++) dot += mic[i]! * ref[offset+i]!;
        if (dot * dot > ECHO_CORRELATION ** 2 * power * energy) return true;
      }
      if (offset + WINDOW === HISTORY) break;
      const out = ref[offset]!, incoming = ref[offset + WINDOW]!;
      rs += incoming - out;
      rp += incoming * incoming - out * out;
    }
    return false;
  }
}
