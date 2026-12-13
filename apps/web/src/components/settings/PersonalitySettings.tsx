"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Save, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { loadPipelineConfig, savePipelineConfig } from "@/lib/live/pipelineConfig";
import { capturePersonality, personalityPipeline, personalitySettings, readPersonalities, rememberCurrent, type Personalities } from "@/lib/personalities";
import { toast } from "@/lib/toast";
import { Button, Input, Textarea, Switch, ListRow } from "@/components/ui";
import { Section } from "./Section";

export function PersonalitySettings() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["settings"], queryFn: api.settings });
  const settings = data as Record<string, string> | undefined;
  const collection = readPersonalities(settings?.personalities);
  const active = collection.profiles.find((p) => p.id === collection.activeId);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [style, setStyle] = useState<string | null>(null);
  const [memory, setMemory] = useState<boolean | null>(null);

  const run = async (action: (fresh: Record<string, string>, current: Personalities) => Promise<void>) => {
    setBusy(true);
    try {
      // Read immediately before saving so changes from other settings editors survive.
      const fresh = await api.settings() as Record<string, string>;
      const edited = { ...fresh, ...(style !== null ? { customInstructions: style } : {}), ...(memory !== null ? { memoryEnabled: memory ? "1" : "0" } : {}) };
      const current = rememberCurrent(readPersonalities(fresh.personalities), loadPipelineConfig(), edited);
      if (name?.trim()) current.profiles = current.profiles.map((p) => p.id === current.activeId ? { ...p, name: name.trim() } : p);
      await action(edited, current);
      await qc.invalidateQueries({ queryKey: ["settings"] });
      setName(null); setStyle(null); setMemory(null); setConfirmDelete(false);
    } catch { toast("Couldn't save the personality. Your current settings are still available."); }
    finally { setBusy(false); }
  };
  const persist = async (current: Personalities, patch: Record<string, string> = {}) => {
    await api.updateSettings({ ...patch, personalities: JSON.stringify(current) });
  };
  const select = (id: string) => void run(async (_fresh, current) => {
    const target = current.profiles.find((p) => p.id === id);
    if (!target) return;
    await persist({ ...current, activeId: id }, personalitySettings(target));
    savePipelineConfig(personalityPipeline(loadPipelineConfig(), target));
  });
  const save = () => void run(async (fresh, current) => {
    const id = current.activeId;
    if (!id) return;
    const patch = { customInstructions: style ?? fresh.customInstructions ?? "", memoryEnabled: (memory ?? fresh.memoryEnabled !== "0") ? "1" : "0" };
    const profile = capturePersonality(id, name ?? active?.name ?? "Personality", loadPipelineConfig(), { ...fresh, ...patch });
    await persist({ ...current, profiles: current.profiles.map((p) => p.id === id ? profile : p) }, patch);
    toast("Personality saved.", "info");
  });
  const create = () => void run(async (fresh, current) => {
    const id = crypto.randomUUID();
    const profile = capturePersonality(id, name?.trim() || `Personality ${current.profiles.length + 1}`, loadPipelineConfig(), fresh);
    await persist({ activeId: id, profiles: [...current.profiles, profile] }, personalitySettings(profile));
  });
  const remove = () => void run(async (_fresh, current) => {
    await persist({ activeId: "", profiles: current.profiles.filter((p) => p.id !== current.activeId) });
  });

  return (
    <Section id="set-voice-personality" title="Personalities" desc="Save a voice with its assistant style, Speaking, Conversation, Pronunciation and Memory settings. Switching saves the current personality first.">
      <div className="flex flex-col gap-3">
        {error && <p role="alert" className="text-label text-danger">Couldn't load personalities. Reopen settings to try again.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Personality" disabled={busy || isLoading || !!error} value={collection.activeId} onChange={(e) => select(e.target.value)} className="min-h-9 min-w-48 rounded-md border border-border bg-control px-3 text-body text-foreground">
            <option value="" disabled>Current settings</option>
            {collection.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <Button size="sm" disabled={busy || isLoading || !!error || collection.profiles.length >= 100} onClick={create}><Plus /> Create from current settings</Button>
        </div>
        <Input aria-label="Personality name" placeholder="Name for a new personality" maxLength={80} value={name ?? active?.name ?? ""} disabled={busy} onChange={(e) => setName(e.target.value)} />
        {active && <>
          <label className="flex flex-col gap-1.5 text-label text-muted-foreground">Assistant style prompt
            <Textarea rows={4} maxLength={2000} value={style ?? settings?.customInstructions ?? ""} disabled={busy} onChange={(e) => setStyle(e.target.value)} />
          </label>
          <ListRow label="Use saved memory" detail="Saved notes stay available in Memory. This controls their inclusion in replies.">
            <Switch on={memory ?? settings?.memoryEnabled !== "0"} onFlip={() => setMemory(!(memory ?? settings?.memoryEnabled !== "0"))} />
          </ListRow>
          <p className="text-caption text-faint">Adjust the voice and the sections below, then save. Use Memory in the sidebar to manage shared notes.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !(name ?? active.name).trim()} onClick={save}><Save /> Save personality</Button>
            <Button size="sm" disabled={busy} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete personality</Button>
          </div>
          {confirmDelete && <div role="alert" className="flex flex-wrap items-center gap-2 text-label">
            <span>Delete {active.name}? Current settings and saved notes will be kept.</span>
            <Button size="sm" disabled={busy} onClick={remove}>Delete</Button>
            <Button size="sm" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</Button>
          </div>}
        </>}
      </div>
    </Section>
  );
}
