import { expect, it } from "vitest";
import { EchoReference } from "./echoReference";

// A swept fundamental with harmonics makes wrong delays distinguishable.
const tone = (t: number) => 0.18 * Math.sin(2 * Math.PI * (150*t + 275*t*t)) + 0.07 * Math.cos(4300*t);

it("matches a quieter, delayed speaker after resampling even across packet boundaries", () => {
  const ref = new EchoReference();
  const audio = Float32Array.from({ length: 24000 }, (_, i) => tone(i / 24000));
  ref.schedule(audio.subarray(0, 11971), 24000, 0, 0);
  ref.schedule(audio.subarray(11971), 24000, 11971 / 24000, 0);
  for (const delay of [0.042, 0.328, 0.68]) {
    const mic = Float32Array.from({ length: 1024 }, (_, i) => -0.21*tone(0.47+i/16000)+0.01);
    ref.matches(mic.subarray(0,512), 0.502+delay);
    expect(ref.matches(mic.subarray(512), 0.534+delay)).toBe(true);
  }
});

it("keeps independent speech and ignores cancelled future audio", () => {
  const ref = new EchoReference();
  ref.schedule(Float32Array.from({ length: 24000 }, (_, i) => tone(i/24000)), 24000, 0, 0);
  const user = Float32Array.from({ length: 512 }, (_, i) => 0.14*Math.sin(i*0.49));
  expect(ref.matches(user, 0.5)).toBe(false);
  ref.cut(0.25);
  const mic = Float32Array.from({ length: 1024 }, (_, i) => tone(0.63+i/16000));
  ref.matches(mic.subarray(0,512), 0.75);
  expect(ref.matches(mic.subarray(512), 0.782)).toBe(false);
});

it("does not mistake clearly audible double-talk for the speaker echo alone", () => {
  const ref = new EchoReference();
  ref.schedule(Float32Array.from({ length: 24000 }, (_, i) => tone(i / 24000)), 24000, 0, 0);
  const mic = Float32Array.from({ length: 1024 }, (_, i) => {
    const t = 0.4 + i / 16000;
    return tone(t) + 0.22 * Math.sin(7000 * t) + 0.09 * Math.cos(9900 * t);
  });
  ref.matches(mic.subarray(0, 512), 0.6);
  expect(ref.matches(mic.subarray(512), 0.632)).toBe(false);
});

it("still recognises delayed echo with room noise and DC offset", () => {
  const ref = new EchoReference();
  ref.schedule(Float32Array.from({ length: 24000 }, (_, i) => tone(i / 24000)), 24000, 0, 0);
  const mic = Float32Array.from({ length: 1024 }, (_, i) => {
    const t = 0.4 + i / 16000;
    return 0.3 * tone(t) + 0.008 * Math.sin(7000 * t) + 0.01;
  });
  ref.matches(mic.subarray(0, 512), 0.6);
  expect(ref.matches(mic.subarray(512), 0.632)).toBe(true);
});
