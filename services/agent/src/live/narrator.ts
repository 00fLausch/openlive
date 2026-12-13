import { createNarrationChoices } from "@openlive/shared/speech/progress";
export { createNarrationChoices } from "@openlive/shared/speech/progress";
import type { Emit } from "../capabilities/types.js";
import type { SseEvent } from "@openlive/shared";

// Spoken progress for a voice turn — kept CLEAN and agent-agnostic. Two pieces:
//
//   1. wrapEmitWithNarration — long tool runs are dead air in a voice call, so this
//      voices a random opening and distinct short follow-ups when tools keep
//      running and nothing else is being said. It rides
//      the out-of-band `say` channel: the client VOICES it but never writes it to the
//      transcript, and it NEVER speaks a raw tool title / shell command (the old bug).
//
//   2. createCommentaryGate — an agent narrates its work as ordinary reply text
//      ("I'm checking the Snake logic now") on the same channel as its final answer.
//      This gate speaks the opening line and the FINAL answer, and reroutes the
//      mid-work commentary between tool calls to the (unspoken) reasoning channel —
//      so speech is just what's intended, for every agent, not a play-by-play.
//
// Guards: first fires 1.5s into a tool call, only if no reply text has streamed
// since that tool started, at most 4 lines a turn, at least 8s apart. Completion,
// reply text, errors and abort stop any waiting timer.

const ARM_MS = 1500;
const MIN_GAP_MS = 8000;
const MAX_LINES = 4;

/** Narration is ON unless the user explicitly turned it off ("0"). The legacy
 *  values ("" = never touched, "1" = explicitly on) both mean enabled. */
export const narrationEnabled = (v: string | undefined | null): boolean => v !== "0";

const choices = createNarrationChoices();

export function wrapEmitWithNarration(emit: Emit, signal: AbortSignal, pick = choices): Emit {
  let textSinceToolStart = false;
  let lastLineAt = -Infinity;
  let lines = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ended = false;
  const active = new Set<string>();
  const used = new Set<string>();

  const arm = () => {
    clearTimeout(timer);
    if (signal.aborted || ended || textSinceToolStart || !active.size || lines >= MAX_LINES) return;
    timer = setTimeout(() => {
      if (signal.aborted || ended || textSinceToolStart || !active.size) return;
      const text = lines === 0 ? pick.opening() : pick.followUp(used);
      lines++; lastLineAt = Date.now();
      // Out-of-band speech never enters the transcript. A single long tool
      // also gets follow-ups; tool completion, answer text and abort stop them.
      void emit({ type: "say", text });
      arm();
    }, Math.max(ARM_MS, MIN_GAP_MS - (Date.now() - lastLineAt)));
    if (typeof timer.unref === "function") timer.unref();
  };
  signal.addEventListener("abort", () => { clearTimeout(timer); active.clear(); }, { once: true });

  return async (e) => {
    if (e.type === "text_delta") { textSinceToolStart = true; clearTimeout(timer); }
    // Legacy tool_start (built-in brain) and rich acp_tool_call both arm the timer.
    if (e.type === "tool_start" || e.type === "acp_tool_call") {
      textSinceToolStart = false;
      clearTimeout(timer);
      if (e.type === "tool_start") active.add(e.id);
      else if (e.call.status === "pending" || e.call.status === "in_progress") active.add(e.call.id);
      else active.delete(e.call.id);
      arm();
    }
    if (e.type === "tool_done") { active.delete(e.id); if (!active.size) clearTimeout(timer); }
    if (e.type === "acp_tool_update" && e.delta.status) {
      if (e.delta.status === "pending" || e.delta.status === "in_progress") active.add(e.delta.id);
      else active.delete(e.delta.id);
      if (!active.size) clearTimeout(timer);
    }
    if (e.type === "done" || e.type === "error") { ended = true; active.clear(); clearTimeout(timer); }
    await emit(e);
  };
}

/** The commentary gate. Speech should be the opening line + the final answer only —
 *  not the running play-by-play. So: before the first tool of the turn, reply text is
 *  spoken as it streams (a natural "let me take a look"); after the first tool, reply
 *  text is BUFFERED — each stretch that's followed by another tool is flushed to the
 *  (unspoken) reasoning channel as mid-work commentary, and whatever remains at the
 *  end (`flush()`) is the final answer, spoken. Agent-agnostic: it only reshapes the
 *  text stream, so it works the same for every coding agent and the built-in brain.
 *
 *  `flush()` is called by the session after the agent's turn resolves (a normal ACP
 *  turn's `done` is sent out-of-band, so the gate can't rely on seeing it). It no-ops
 *  after abort, so a barged-in turn never voices a stale buffered answer. */
export function createCommentaryGate(inner: Emit, signal: AbortSignal): { emit: Emit; flush: () => Promise<void> } {
  let sawTool = false;
  let buf = "";
  const flushBufAs = async (type: "reasoning_delta" | "text_delta") => {
    const text = buf;
    buf = "";
    if (text.trim() && !signal.aborted) await inner({ type, text } as SseEvent);
  };
  return {
    emit: async (e) => {
      if (e.type === "text_delta") {
        if (!sawTool) return void (await inner(e)); // opening line — speak as it streams
        buf += e.text;                              // mid/late reply — hold until classified
        return;
      }
      if (e.type === "tool_start" || e.type === "acp_tool_call") {
        await flushBufAs("reasoning_delta"); // text before this tool was commentary
        sawTool = true;
      }
      await inner(e);
    },
    flush: () => flushBufAs("text_delta"), // whatever's left after the last tool = the answer
  };
}
