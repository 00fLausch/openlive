import { expect, test, vi } from "vitest";
import { progressSpeech } from "./progressSpeech";

test("the legacy execute cue rotates across turns, follows up, then stops", () => {
  vi.useFakeTimers();
  try {
    const fixed = "Ich kümmere mich gerade darum.";
    const said: string[] = [];
    const voice = progressSpeech(text => said.push(text));
    for (let i = 0; i < 4; i++) {
      voice.reset();
      voice.say(fixed);
      vi.advanceTimersByTime(8000);
      voice.stop();
      vi.advanceTimersByTime(20000);
    }
    expect(said).toHaveLength(8);
    expect(said).not.toContain(fixed);
    expect(new Set(said).size).toBe(8);
    voice.reset();
    voice.say("Moment, ich schau mal nach.");
    vi.advanceTimersByTime(20000);
    expect(said.slice(8)).toEqual(["Moment, ich schau mal nach."]);
  } finally { vi.useRealTimers(); }
});
