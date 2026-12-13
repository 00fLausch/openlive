import { mergePipelineConfig, type PipelineConfig } from "./live/pipelineConfig";

export interface Personality {
  id: string;
  name: string;
  pipeline: PipelineConfig;
  customInstructions: string;
  narrateProgress: string;
  memoryEnabled: string;
}
export interface Personalities { activeId: string; profiles: Personality[] }
export type PersonalitySettings = Record<string, string | undefined>;

/** A missing profile collection leaves all existing settings in use. */
export function readPersonalities(raw?: string): Personalities {
  try {
    const value = JSON.parse(raw ?? "null");
    if (!value || !Array.isArray(value.profiles)) return { activeId: "", profiles: [] };
    const ids = new Set<string>();
    const profiles: Personality[] = [];
    for (const p of value.profiles.slice(0, 100)) {
      if (!p || typeof p.id !== "string" || !p.id || p.id.length > 100 || ids.has(p.id) || typeof p.name !== "string" || !p.name.trim()) continue;
      ids.add(p.id);
      profiles.push({ id: p.id, name: p.name.trim().slice(0, 80), pipeline: mergePipelineConfig(p.pipeline), customInstructions: typeof p.customInstructions === "string" ? p.customInstructions.slice(0, 2000) : "", narrateProgress: p.narrateProgress === "0" ? "0" : "1", memoryEnabled: p.memoryEnabled === "0" ? "0" : "1" });
    }
    return { activeId: profiles.some((p) => p.id === value.activeId) ? value.activeId : "", profiles };
  } catch { return { activeId: "", profiles: [] }; }
}

export function capturePersonality(id: string, name: string, pipeline: PipelineConfig, settings: PersonalitySettings): Personality {
  return { id, name: name.trim().slice(0, 80), pipeline: mergePipelineConfig(pipeline), customInstructions: settings.customInstructions ?? "", narrateProgress: settings.narrateProgress === "0" ? "0" : "1", memoryEnabled: settings.memoryEnabled === "0" ? "0" : "1" };
}

export function rememberCurrent(collection: Personalities, pipeline: PipelineConfig, settings: PersonalitySettings): Personalities {
  return { ...collection, profiles: collection.profiles.map((p) => p.id === collection.activeId ? capturePersonality(p.id, p.name, pipeline, settings) : p) };
}

/** Restore personality-owned fields only; provider, STT and device settings stay current. */
export function personalityPipeline(current: PipelineConfig, profile: Personality): PipelineConfig {
  return mergePipelineConfig({ ...current, tts: profile.pipeline.tts, turn: profile.pipeline.turn, vad: { ...current.vad, redemptionMs: profile.pipeline.vad.redemptionMs }, pronunciations: profile.pipeline.pronunciations });
}

export function personalitySettings(profile: Personality): Record<string, string> {
  return { customInstructions: profile.customInstructions, narrateProgress: profile.narrateProgress, memoryEnabled: profile.memoryEnabled };
}
