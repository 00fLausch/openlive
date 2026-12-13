// OpenLive-Komet-v1. Distances are percentages of the combined icon and label.
const profile = {
  width: 60, edge: 100, reach: 135, opacity: 75, glow: 90, light: 120,
  front: 147, tail: 94, floor: 69, depth: 2.8, soft: 2.65, gray: 69,
  run: 1850, wait: 250, intro: 700, nose: 120, ease: 19, size: 15,
};
const colors: Record<"thinking" | "reasoning" | "terminal", [number[], number[]]> = {
  thinking: [[25, 100, 226], [70, 174, 255]],
  reasoning: [[7, 157, 83], [46, 255, 140]],
  terminal: [[192, 24, 44], [255, 72, 78]],
};
export type WaveTone = keyof typeof colors;
export type WavePhase = "intro" | "forward" | "return";
export const wavePause = (tone: WaveTone) => tone === "thinking" ? 500 : profile.wait;
export const waveSize = profile.size;
const gray = [162, 166, 176].map(v => Math.round(v * profile.gray / 100));
export const waveInk = "rgb(" + gray.join(",") + ")";
const smooth = (t: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2;
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i]! - v) * t));
const gradients = new Map<string, string>();

export function waveGradient(tone: WaveTone, intro: boolean) {
  const key = tone + intro;
  const cached = gradients.get(key);
  if (cached) return cached;
  const s = profile;
  const [base, peak] = colors[tone];
  const stops: string[] = [];
  function add(d: number, side: number, radius: number) {
    const u = d / radius;
    const outer = side < 0 ? s.tail : s.front;
    const intensity = u <= 1 ? (1 - smooth(u)) ** s.depth : smooth((d - radius) / outer) ** s.soft;
    const floor = intro && side > 0 ? 0 : s.floor;
    const alpha = (floor + ((u <= 1 ? s.opacity : 100) - floor) * intensity) / 100;
    const hue = mix(base, peak, s.light / 100 * Math.exp(-0.5 * (u * 100 / s.glow) ** 2));
    const rgb = mix(hue, gray, smooth(1 + (u * 100 - s.reach) / (s.reach * s.edge / 100)));
    stops.push(`rgba(${rgb.join(",")},${alpha.toFixed(5)}) ${(50 + side * d / 7).toFixed(5)}%`);
  }
  for (let i = 32; i > 0; i--) add(s.width + s.tail * i / 32, -1, s.width);
  for (let i = 48; i >= 0; i--) add(s.width * i / 48, -1, s.width);
  const radius = intro ? s.width * s.nose / 100 : s.width;
  for (let i = 1; i <= 48; i++) add(radius * i / 48, 1, radius);
  if (!intro) for (let i = 1; i <= 32; i++) add(radius + s.front * i / 32, 1, radius);
  const gradient = "linear-gradient(90deg," + stops.join(",") + ")";
  gradients.set(key, gradient);
  return gradient;
}

export function waveMotion(phase: WavePhase, tone: WaveTone) {
  const s = profile;
  const start = phase === "intro" ? s.width * s.nose / 100 : s.width + s.front;
  // Turn just beyond the last glyph while the blue tail is still visible.
  // Shorten the time in proportion to the path to preserve the travel speed.
  const fullDistance = 100 + start + s.width + s.tail;
  const distance = tone === "thinking" ? start + 108 : fullDistance;
  const frames = Array.from({ length: 61 }, (_, i) => {
    const f = phase === "return" ? 1 - i / 60 : i / 60;
    const x = -start + (f + (smooth(f) - f) * s.ease / 100) * distance;
    return { backgroundPosition: (350 - x) / 6 + "% 50%" };
  });
  const base = phase === "intro" ? s.intro : s.run;
  const duration = tone === "thinking" ? base * 0.8 * distance / fullDistance : base * 1.12;
  return { frames, duration: Math.round(duration) };
}
