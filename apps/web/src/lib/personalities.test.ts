import { describe, expect, it } from "vitest";
import { DEFAULT_PIPELINE_CONFIG, mergePipelineConfig } from "./live/pipelineConfig";
import { capturePersonality, personalityPipeline, personalitySettings, readPersonalities, rememberCurrent } from "./personalities";

const pipeline = () => mergePipelineConfig(DEFAULT_PIPELINE_CONFIG);

describe("personalities", () => {
  it("keeps existing settings untouched until a profile is created", () => {
    expect(readPersonalities()).toEqual({ activeId: "", profiles: [] });
    expect(readPersonalities("bad JSON")).toEqual({ activeId: "", profiles: [] });
  });

  it("round-trips separate voices, prompts, speaking, conversation, pronunciation and memory", () => {
    const cfg = pipeline();
    cfg.tts = { ...cfg.tts, voice: "af_bella", speed: 1.4 };
    cfg.turn.backchannels = true;
    cfg.vad.redemptionMs = 800;
    cfg.pronunciations = [{ from: "Ada", to: "Ay-duh", wholeWord: true, matchCase: false }];
    const a = capturePersonality("a", "  Ada  ", cfg, { customInstructions: "Speak gently", memoryEnabled: "0", narrateProgress: "0" });
    const b = capturePersonality("b", "Bea", pipeline(), { customInstructions: "Be brief" });
    const result = readPersonalities(JSON.stringify({ activeId: "a", profiles: [a, b] }));
    expect(result).toEqual({ activeId: "a", profiles: [a, b] });
    expect(personalitySettings(result.profiles[0]!)).toEqual({ customInstructions: "Speak gently", memoryEnabled: "0", narrateProgress: "0" });
    expect(personalityPipeline(pipeline(), a)).toMatchObject({ tts: { voice: "af_bella", speed: 1.4 }, turn: { backchannels: true }, vad: { redemptionMs: 800 }, pronunciations: cfg.pronunciations });
  });

  it("saves only the outgoing active profile, without sharing nested objects", () => {
    const a = capturePersonality("a", "Ada", pipeline(), { customInstructions: "A" });
    const b = capturePersonality("b", "Bea", pipeline(), { customInstructions: "B" });
    const cfg = pipeline(); cfg.tts.speed = 1.5;
    const saved = rememberCurrent({ activeId: "a", profiles: [a, b] }, cfg, { customInstructions: "Changed", memoryEnabled: "0" });
    cfg.tts.speed = 2;
    expect(saved.profiles[0]).toMatchObject({ customInstructions: "Changed", memoryEnabled: "0", pipeline: { tts: { speed: 1.5 } } });
    expect(saved.profiles[1]).toEqual(b);
    expect(a.customInstructions).toBe("A");
  });

  it("restores voice-owned settings while retaining current STT and device choices", () => {
    const a = capturePersonality("a", "Ada", pipeline(), {});
    const cfg = pipeline(); cfg.language = "de"; cfg.stt.whisperSize = "small"; cfg.vad.speechThreshold = 0.8; cfg.allowRestricted = true;
    const restored = personalityPipeline(cfg, a);
    expect(restored).toMatchObject({ language: "de", stt: { whisperSize: "small" }, vad: { speechThreshold: 0.8 }, allowRestricted: true });
  });

  it("ignores malformed and duplicate profiles and clears a missing active id", () => {
    const a = capturePersonality("a", "Ada", pipeline(), {});
    expect(readPersonalities(JSON.stringify({ activeId: "missing", profiles: [null, a, a, { id: "b", name: "" }] }))).toEqual({ activeId: "", profiles: [a] });
  });
});
