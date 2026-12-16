import { describe, expect, it } from "vitest";
import { advancePhase, articulation, coatSpring, decorate, expression, glassBody, lin, MARK_POSE, micGate, mixFrame, orbPixelRatio, srgb, TARGETS, transitionTo, voiceBands, WAVE_ORB_RADIUS, WAVE_ORB_STATES } from "./waveOrb";

describe("wave orb colour", () => {
  it("round-trips sRGB through linear light", () => {
    for (let v = 0; v <= 1; v += 0.05) expect(srgb(lin(v))).toBeCloseTo(v, 9);
  });

  it("mixes in linear light, so black to white passes a bright middle, not sRGB grey", () => {
    const black = { n: [], c: [0, 0, 0], pigment: [0, 0, 0] }, white = { n: [], c: [1, 1, 1], pigment: [1, 1, 1] };
    expect(srgb(mixFrame(black, white, 0.5).c[0]!)).toBeCloseTo(0.7354, 3);
  });

  it("blends distinct coat colours continuously across interrupted transitions", () => {
    const { idle, listening, thinking, speaking } = TARGETS;
    expect(new Set([idle, listening, thinking, speaking].map(s => s.pigment.join())).size).toBe(4);
    const midway = mixFrame(idle, listening, 0.5);
    midway.pigment.forEach((v, i) => expect(v).toBeCloseTo((idle.pigment[i]! + listening.pigment[i]!) / 2));
    expect(mixFrame(midway, speaking, 0).pigment).toEqual(midway.pigment);
  });
  it("has six colours and every parameter for each state", () => {
    for (const name of Object.keys(WAVE_ORB_STATES) as (keyof typeof WAVE_ORB_STATES)[]) {
      expect(TARGETS[name].c).toHaveLength(18);
      expect(TARGETS[name].n.every(Number.isFinite)).toBe(true);
    }
  });

  it("tints the glass body deep in the state's own hue, lit toward the upper-left", () => {
    const body = (name: keyof typeof WAVE_ORB_STATES, lift = 1) => glassBody(TARGETS[name].c.map(srgb), lift);
    for (const name of Object.keys(WAVE_ORB_STATES) as (keyof typeof WAVE_ORB_STATES)[]) {
      const lit = body(name), shadow = body(name, 0);
      // Deep, so the threads keep their contrast, yet never the old near-black.
      expect(Math.max(...lit)).toBeLessThan(0.4);
      expect(Math.max(...lit)).toBeGreaterThan(0.1);
      lit.forEach((v, k) => expect(v).toBeGreaterThan(shadow[k]!));
    }
    const [r, g, b] = body("listening");
    expect(r).toBeGreaterThan(g!);
    expect(g).toBeGreaterThan(b!);
    const [tr, tg, tb] = body("thinking");
    expect(tb).toBeGreaterThan(tg!);
    expect(tg).toBeGreaterThan(tr!);
    const [gr, gg, gb] = body("reasoning");
    expect(gg).toBeGreaterThan(gr! * 2);
    expect(gg).toBeGreaterThan(gb!);
    const [sr, sg, sb] = body("speaking");
    expect(sr).toBeGreaterThan(sg!);
    expect(sr).toBeGreaterThan(sb!);
  });
});

describe("wave orb transitions", () => {
  it("blends working palettes smoothly and settles slowly into rest", () => {
    const into = transitionTo("speaking", false), out = transitionTo("idle", false);
    expect(into.dur).toBe(900);
    expect(into.ease(0.5)).toBeCloseTo(0.5);
    expect(out.dur).toBe(1200);
    expect(out.ease(0.5)).toBeCloseTo(0.5);
    expect(transitionTo("speaking", true).dur).toBe(300);
  });

  it("starts an interrupted transition from what is on screen", () => {
    const shown = mixFrame(TARGETS.idle, TARGETS.thinking, 0.4);
    const next = mixFrame(shown, TARGETS.error, 0);
    expect(next).toEqual(shown);
    mixFrame(shown, TARGETS.error, 1).n.forEach((v, i) => expect(v).toBeCloseTo(TARGETS.error.n[i]!, 12));
  });
});

describe("the mark", () => {
  it("is the speaking orb at half pace, humming a steady voice in place of audio, breathing", () => {
    const { mark, speaking } = TARGETS;
    expect(mark.c).toEqual(speaking.c);
    const differ = mark.n.map((v, i) => (v === speaking.n[i] ? -1 : i)).filter((i) => i >= 0);
    expect(differ).toHaveLength(3); // speed, breathe and hum; audio included, it answers the hum
    expect(WAVE_ORB_STATES.mark.speed).toBe(WAVE_ORB_STATES.speaking.speed / 2);
    expect(WAVE_ORB_STATES.mark.hum).toBeGreaterThan(0);
    expect(WAVE_ORB_STATES.mark.breathe).toBeGreaterThan(0);
  });

  it("rests on a real frame of the speaking wave, and holds it with no time passing", () => {
    const w = new Array(11).fill(0);
    advancePhase(w, 37.961);
    w.forEach((v, i) => expect(MARK_POSE[i]).toBeCloseTo(v, 2));
    // Drift at half a turn: the crest, sin(x + drift), rises on the left and falls on the right.
    expect(MARK_POSE[3]).toBeCloseTo(Math.PI, 2);
    const still = [...MARK_POSE];
    advancePhase(still, 0);
    expect(still).toEqual(MARK_POSE);
  });

  it("glides into any other state rather than snapping", () => {
    expect(transitionTo("idle", false).dur).toBe(1200);
    const half = mixFrame(TARGETS.mark, TARGETS.idle, 0.5);
    half.n.forEach((v, i) => expect(v).toBeCloseTo((TARGETS.mark.n[i]! + TARGETS.idle.n[i]!) / 2, 12));
  });
});

describe("voiceBands", () => {
  it("folds five octave bands into low, mid, high and an overall level", () => {
    expect(voiceBands([0.2, 0.4, 0.5, 0.6, 0.8], 0)).toEqual({ low: expect.closeTo(0.3), mid: 0.5, high: expect.closeTo(0.7), all: expect.closeTo(0.5) });
  });

  it("lets a louder level meter lift the overall level", () => {
    expect(voiceBands([0.1, 0.1, 0.1, 0.1, 0.1], 0.9).all).toBe(0.9);
  });

  it("drives every band from the level when there is no spectrum", () => {
    expect(voiceBands(undefined, 0.4)).toEqual({ low: 0.4, mid: 0.4, high: 0.4, all: 0.4 });
    expect(voiceBands([], 0)).toEqual({ low: 0, mid: 0, high: 0, all: 0 });
  });

  it("treats missing bands as silence", () => {
    expect(voiceBands([1], 0)).toEqual({ low: 0.5, mid: 0, high: 0, all: 0.2 });
  });
});

describe("advancePhase", () => {
  const RATES = [0.37, 0.51, 0.73, 2.4, 1.9, 1.3, 3.2, 0.62, 0.41, 0.23];

  it("stays bounded and matches the unwrapped wave after days of running", () => {
    const w = new Array(11).fill(0);
    let phase = 0;
    const step = 1.35 / 60; // thinking speed at 60 fps
    for (let i = 0; i < 3 * 24 * 3600 * 60; i += 997) {
      advancePhase(w, step * 997);
      phase += step * 997;
    }
    RATES.forEach((r, i) => {
      expect(w[i]).toBeGreaterThanOrEqual(0);
      expect(w[i]).toBeLessThan(2 * Math.PI);
      expect(Math.sin(w[i])).toBeCloseTo(Math.sin(phase * r), 6);
      expect(Math.cos(w[i])).toBeCloseTo(Math.cos(phase * r), 6);
    });
    expect(w[10]).toBeCloseTo((phase * 0.35) % 1, 6);
  });

  it("never jumps across a wrap", () => {
    const w = new Array(11).fill(0);
    w[3] = 2 * Math.PI - 1e-4;
    const before = Math.sin(w[3]);
    advancePhase(w, 1e-3);
    expect(w[3]).toBeLessThan(0.01);
    expect(Math.abs(Math.sin(w[3]) - before)).toBeLessThan(0.01);
  });
});

describe("WAVE_ORB_RADIUS", () => {
  it("leaves room for the brightest glow, off the widest contour, to fade out before the canvas edge", () => {
    const glow = Math.max(...Object.values(WAVE_ORB_STATES).map((s) => ("edgeGlow" in s ? s.edgeGlow : 0)));
    const edge = 1 / WAVE_ORB_RADIUS - 1.09; // ball radii past the widest contour
    expect(glow * Math.exp(-edge * 8.8) * 255).toBeLessThanOrEqual(1);
    expect(WAVE_ORB_RADIUS).toBeGreaterThan(0.5);
  });
});

describe("speech articulation", () => {
  const vowel = { low: 0.8, mid: 0.65, high: 0.3, all: 0.7 };

  it("closes on a pause even while spectral energy lingers", () => {
    const move = articulation();
    expect(move(vowel, 0.8, 0.06).jaw).toBeGreaterThan(0.75);
    expect(move(vowel, 0, 0.15).jaw).toBeLessThan(0.05);
  });

  it("rounds low vowels and narrows the opening on sibilants", () => {
    const low = articulation()({ ...vowel, mid: 0.1, high: 0.05 }, 0.8, 0.2);
    const high = articulation()({ ...vowel, low: 0.1, high: 0.9 }, 0.8, 0.2);
    expect(low.round).toBeGreaterThan(high.round);
    expect(high.spread).toBeGreaterThan(low.spread);
    expect(high.jaw).toBeLessThan(low.jaw);
  });

  it("lets the tongue trail the jaw through attack and release", () => {
    const move = articulation();
    const attack = move(vowel, 0.8, 0.04);
    expect(attack.follow).toBeLessThan(attack.jaw);
    move(vowel, 0.8, 0.15);
    const release = move(vowel, 0, 0.06);
    expect(release.follow).toBeGreaterThan(release.jaw);
  });

  it("forms the next rounded vowel even on a quiet onset", () => {
    const onset = articulation()({ ...vowel, mid: 0.12, high: 0.03 }, 0.1, 0.04);
    expect(onset.round).toBeGreaterThan(onset.jaw);
  });
  it("resets the moving lips for reduced motion", () => {
    const move = articulation();
    move(vowel, 1, 0.1);
    expect(move(vowel, 1, 0.1, true)).toEqual({ jaw: 0, round: 0, spread: 0, follow: 0 });
  });
});
describe("orb rendering density", () => {
  it("supersamples the live face without turning icons into faces", () => {
    expect(orbPixelRatio(360, 360, WAVE_ORB_RADIUS, 1)).toBe(2);
    expect(orbPixelRatio(64 / WAVE_ORB_RADIUS, 64 / WAVE_ORB_RADIUS, WAVE_ORB_RADIUS, 1)).toBe(2);
    expect(orbPixelRatio(40, 40, WAVE_ORB_RADIUS, 1)).toBe(1);
  });

  it("bounds extra samples and keeps native detail on high-density screens", () => {
    expect(orbPixelRatio(800, 800, WAVE_ORB_RADIUS, 1) * 800).toBe(1024);
    expect(orbPixelRatio(360, 360, WAVE_ORB_RADIUS, 3)).toBe(3);
    expect(orbPixelRatio(1280, 1280, WAVE_ORB_RADIUS, 2)).toBe(2);
  });
});
describe("the fluffy mark", () => {
  // A context that records every call it receives, so the drawing itself is
  // the assertion: fur strokes, eye ellipses, a nose path.
  const drawn = (w: number, h: number) => {
    const calls: string[] = [];
    // Every method records its name; gradient factories answer a stub with the
    // one method they are asked for.
    const ctx = new Proxy({} as CanvasRenderingContext2D, {
      get: (_t, prop) => () => { calls.push(String(prop)); return { addColorStop: () => {} }; },
    });
    decorate(ctx, w, h, WAVE_ORB_RADIUS, new Float32Array(18).fill(0.9), 0);
    return calls;
  };

  it("rings a big ball with fur, eyes and a nose", () => {
    const calls = drawn(300, 300);
    expect(calls).toContain("stroke"); // the fur strands
    expect(calls.filter((c) => c === "quadraticCurveTo").length).toBeGreaterThan(2); // the fur bends
    expect(calls).toContain("createRadialGradient"); // the soft discs and rings
    expect(calls.filter((c) => c === "ellipse")).toHaveLength(2);
    expect(calls).toContain("bezierCurveTo");
  });

  it("moves the coat with a delayed response that settles after speech", () => {
    const spring = coatSpring();
    expect(spring(0, 0.1)).toBe(0);
    const first = spring(1, 1 / 60);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.1);
    expect(spring(1, 0.1)).toBeGreaterThan(0.5);
    expect(spring(0, 0.02)).toBeGreaterThan(0.3);
    expect(spring(0, 1)).toBeCloseTo(0, 3);
    expect(spring(1, 0.1, true)).toBe(0);
    expect(spring(0, 0.1)).toBe(0);
  });

  it("keeps the same motion at different frame rates", () => {
    const slow = coatSpring(), fast = coatSpring();
    fast(1, 1 / 60);
    expect(fast(1, 1 / 60)).toBeCloseTo(slow(1, 1 / 30), 8);
  });

  it("fully closes the lids, then opens them more slowly", () => {
    expect(expression(0, 0).open).toBe(1);
    expect(expression(2.48, 1).open).toBe(0);
    expect(expression(2.5, 0).open).toBe(0);
    expect(expression(2.55, 0).open).toBeGreaterThan(0);
    expect(expression(2.55, 0).open).toBeLessThan(0.5);
    expect(expression(2.67, 0).open).toBe(1);
  });
  it("blinks, glances and lifts the gaze during speech", () => {
    expect(expression(2.47, 0).open).toBeLessThan(0.1);
    expect(expression(2.7, 0).open).toBe(1);
    expect(expression(1.7, 0).x).toBeLessThan(0);
    expect(expression(0, 1).y).toBeLessThan(expression(0, 0).y);
  });
  it("leaves an icon-sized orb as the plain glass logo", () => {
    expect(drawn(40, 40)).toHaveLength(0);
  });

  it("draws fur but no face on a ball too small for a face", () => {
    const calls = drawn(70, 70); // ~43 device px across: fur, no eyes yet
    expect(calls).toContain("stroke");
    expect(calls).not.toContain("ellipse");
    expect(calls).not.toContain("bezierCurveTo");
  });
});

describe("micGate", () => {
  const room = [0.62, 0.55, 0.3, 0.1, 0.01];
  const settle = (gate: ReturnType<typeof micGate>, secs: number) => {
    let out: number[] = [];
    for (let t = 0; t < secs; t += 1 / 60) out = gate(room.map((v) => v + 0.02 * Math.sin(t * 13)), 1 / 60);
    return out;
  };

  it("reads a quiet room as silence, even one the mic opened on ramping up", () => {
    const gate = micGate();
    gate([0, 0, 0, 0, 0], 1 / 60);
    gate([0.45, 0.09, 0, 0, 0], 1 / 60);
    expect(Math.max(...settle(gate, 2))).toBe(0);
  });

  it("lifts speech above the room to most of full scale", () => {
    const gate = micGate();
    settle(gate, 2);
    const speech = gate(room.map((v) => v + 0.3), 1 / 60);
    expect(voiceBands(speech, 0).all).toBeGreaterThan(0.6);
  });

  it("still hears the end of a long sentence", () => {
    const gate = micGate();
    settle(gate, 2);
    let out: number[] = [];
    for (let t = 0; t < 1.5; t += 1 / 60) out = gate(room.map((v) => v + 0.3), 1 / 60);
    expect(voiceBands(out, 0).all).toBeGreaterThan(0.3);
  });

  it("gives an analyser that has not filled yet as silence", () => {
    expect(micGate()([0, 0, 0, 0, 0], 1 / 60)).toEqual([0, 0, 0, 0, 0]);
  });
});


describe("state-specific expression", () => {
  it("rests with sleepy eyelids and keeps an alert listening face", () => {
    expect(expression(0, 0, "idle").open).toBeCloseTo(0.64);
    expect(expression(0, 0, "listening").open).toBe(1);
    expect(expression(2.48, 0, "idle").open).toBe(0);
  });
  it("looks farther around while thinking", () => {
    expect(Math.abs(expression(1.7, 0, "thinking").x)).toBeGreaterThan(Math.abs(expression(1.7, 0, "listening").x));
    for (let t = 0; t < 30; t += 0.1) {
      const face = expression(t, 0, "idle");
      expect(face.open).toBeGreaterThanOrEqual(0);
      expect(face.open).toBeLessThanOrEqual(1);
    }
  });
});
