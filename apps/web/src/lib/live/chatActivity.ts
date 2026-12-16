import type { Part } from "@/lib/chatStore";
import { kindMeta, toolActive } from "./toolMeta";
import { formatDuration, summarizeWork, type ToolPart } from "./timeline";

// How one assistant turn reads in the chat: all quiet work (reasoning, tool
// calls) of the turn folds into ONE collapsible group; only spoken answers stay
// in the open. While the work runs, the collapsed group names the step that is
// active right now (and, for reasoning, streams its text into a small live
// bubble beside it). Pure, so this is unit-tested.

export type TextPart = Part & { kind: "text" };
export type WorkPart =
  | (Part & { kind: "reasoning" })
  | (Part & { kind: "tool" })
  | (Part & { kind: "acp_tool" });
export type TurnBlock =
  | { kind: "text"; part: TextPart }
  | { kind: "work"; parts: WorkPart[] };

export function groupTurnParts(parts: Part[]): TurnBlock[] {
  const work: WorkPart[] = [];
  const texts: TextPart[] = [];
  for (const p of parts) {
    if (p.kind === "text") texts.push(p);
    else work.push(p);
  }
  if (!work.length) return texts.map((part) => ({ kind: "text", part }));
  // One collection point per turn, where the work started (before the answer
  // that follows it, after any sentence that was already spoken before it).
  const at = parts.findIndex((p) => p.kind !== "text");
  const before = parts.slice(0, at).filter((p): p is TextPart => p.kind === "text");
  const after = parts.slice(at).filter((p): p is TextPart => p.kind === "text");
  return [
    ...before.map((part) => ({ kind: "text" as const, part })),
    { kind: "work" as const, parts: work },
    ...after.map((part) => ({ kind: "text" as const, part })),
  ];
}

export type ActivityTone = "reasoning" | "terminal";

export interface ActiveStep {
  kind: "reasoning" | "tool" | "acp_tool";
  label: string;
  tone: ActivityTone;
  text: string;
  /** A shell/command step: the orb takes its action colour only for this, not for every tool. */
  command?: boolean;
}

const isPendingAcp = (p: Part): p is Part & { kind: "acp_tool" } =>
  p.kind === "acp_tool" && (p.call.status === "pending" || p.call.status === "in_progress");

/** The step running right now, or null when the turn is between steps / done. */
export function activeStep(parts: Part[], streaming: boolean): ActiveStep | null {
  const last = parts[parts.length - 1];
  if (!last) return null;
  if (last.kind === "reasoning") {
    if (!streaming) return null;
    return { kind: "reasoning", label: "Reasoning", tone: "reasoning", text: last.text };
  }
  if (last.kind === "tool") {
    if (last.done) return null;
    return { kind: "tool", label: `${toolActive(last.tool, last.summary)}…`, tone: "terminal", text: last.summary ?? "",
      command: last.tool === "shell" || last.tool === "execute" };
  }
  if (isPendingAcp(last)) {
    return { kind: "acp_tool", label: `${kindMeta(last.call.kind).active}: ${last.call.title}`, tone: "terminal", text: last.call.title,
      command: last.call.kind === "execute" };
  }
  return null;
}

/** What a finished (or waiting) group says on its collapsed row. */
export function workSummary(parts: WorkPart[], startedAt?: number, endedAt?: number): string {
  const tools = parts.filter((p): p is ToolPart => p.kind === "tool" || p.kind === "acp_tool");
  const took = startedAt != null && endedAt != null && endedAt > startedAt
    ? formatDuration(endedAt - startedAt) : null;
  if (!tools.length) return took ? `Thought for ${took}` : "Reasoning";
  const { label } = summarizeWork(tools);
  const steps = tools.length > 1 ? ` · ${tools.length} steps` : "";
  return `${label}${steps}${took ? ` · ${took}` : ""}`;
}

/** When the turn's work began: its first timestamped part. */
export function workStart(parts: WorkPart[]): number | undefined {
  for (const p of parts) if (p.at != null) return p.at;
  return undefined;
}
