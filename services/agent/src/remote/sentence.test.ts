// The TTS sentence splitter: complete sentences on punctuation, decimals kept
// whole, symbols stripped, a long run cut at its last space.
import { describe, expect, it } from "vitest";
import { SentenceSplitter } from "./sentence.js";

describe("SentenceSplitter", () => {
  it("releases complete sentences as the text streams in", () => {
    const s = new SentenceSplitter();
    expect(s.push("Guten Tag. ")).toEqual(["Guten Tag."]);
    expect(s.push("Wie kann ich helfen?")).toEqual(["Wie kann ich helfen?"]);
    expect(s.push("Noch was")).toEqual([]);
    expect(s.flush()).toBe("Noch was");
  });

  it("keeps decimals whole", () => {
    const s = new SentenceSplitter();
    expect(s.push("Es kostet 3.5 Euro. ")).toEqual(["Es kostet 3.5 Euro."]);
  });

  it("strips symbols from the spoken text", () => {
    const s = new SentenceSplitter();
    expect(s.push("Klar, **so** machen wir das! ")).toEqual(["Klar, so machen wir das!"]);
  });

  it("cuts a long run without punctuation at its last space", () => {
    const s = new SentenceSplitter();
    const out = s.push("Wort ".repeat(80).trim()); // ~400 chars, no sentence end
    expect(out).toHaveLength(1);
    expect(out[0]!.length).toBeLessThan(320);
  });

  it("reset drops the buffer", () => {
    const s = new SentenceSplitter();
    s.push("Half ");
    s.reset();
    expect(s.flush()).toBe("");
  });
});