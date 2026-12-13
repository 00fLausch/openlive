// The narrator voices a clean status line into silent tool runs (out-of-band `say`,
// never a raw tool title). The commentary gate keeps speech to the opening line + the
// final answer. If the throttle/gating breaks, it talks over the agent or goes silent;
// if the gate breaks, mid-work commentary leaks into speech.
import { expect, test, vi } from "vitest";
import type { SseEvent } from "@openlive/shared";
import { createNarrationChoices, wrapEmitWithNarration, createCommentaryGate } from "./narrator.ts";

function harness(pick = createNarrationChoices()) {
  const out: SseEvent[] = [];
  const ac = new AbortController();
  const emit = wrapEmitWithNarration(async (e) => { out.push(e); }, ac.signal, pick);
  // Status lines ride the out-of-band `say` channel now — never text_delta.
  const narrated = () => out.filter((e) => e.type === "say");
  return { out, ac, emit, narrated };
}

test("narrates a silent slow tool in German even when the plan is in English", async () => {
  vi.useFakeTimers();
  const { emit, narrated } = harness();
  await emit({ type: "todos", items: [{ text: "Read the config", done: true }, { text: "Fix the parser", done: false }] });
  await emit({ type: "tool_start", id: "1", tool: "Edit · /repo/src/parser.ts" });
  await vi.advanceTimersByTimeAsync(1600);
  expect(narrated()).toHaveLength(1);
  expect(["Moment, ich schau mal nach.", "Das schau ich mir mal genauer an.", "Sekunde, da schau ich mal nach.", "Ich prüf das mal"]).toContain((narrated()[0] as { text: string }).text);
  vi.useRealTimers();
});

test("status line is a clean random opening — NEVER the raw tool title", async () => {
  vi.useFakeTimers();
  const out: SseEvent[] = [];
  const ac = new AbortController();
  const emit = wrapEmitWithNarration(async (e) => { out.push(e); }, ac.signal);
  // A raw Codex-style command title must never be spoken.
  await emit({ type: "acp_tool_call", call: { id: "1", kind: "execute", title: "sed -n '1,80p' build | head -80", status: "in_progress", locations: [], content: [] } as never });
  await vi.advanceTimersByTimeAsync(1600);
  const said = out.filter((e) => e.type === "say").map((e) => (e as { text: string }).text);
  expect(said).toHaveLength(1);
  expect(["Moment, ich schau mal nach.", "Das schau ich mir mal genauer an.", "Sekunde, da schau ich mal nach.", "Ich prüf das mal"]).toContain(said[0]);
  vi.useRealTimers();
});

test("separate turns exhaust the openings and follow-ups without repeating across refills", async () => {
  vi.useFakeTimers();
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  try {
    const pick = createNarrationChoices();
    const openings: string[] = [], followUps: string[] = [];
    for (let i = 0; i < 16; i++) {
      const { emit, narrated, ac } = harness(pick);
      await emit({ type: "tool_start", id: "long", tool: "wait" });
      await vi.advanceTimersByTimeAsync(9500);
      const lines = narrated().map(e => (e as { text: string }).text);
      expect(lines).toHaveLength(2);
      openings.push(lines[0]!);
      followUps.push(lines[1]!);
      ac.abort();
    }
    for (let i = 0; i < openings.length; i += 4) expect(new Set(openings.slice(i, i + 4)).size).toBe(4);
    expect(new Set(followUps.slice(0, 15)).size).toBe(15);
    for (const lines of [openings, followUps]) expect(lines.some((line, i) => line === lines[i - 1])).toBe(false);
  } finally { random.mockRestore(); vi.useRealTimers(); }
});

test("one long tool gets an opening then different follow-ups, and completion silences it", async () => {
  vi.useFakeTimers();
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  try {
    const { emit, narrated } = harness();
    await emit({ type: "tool_start", id: "long", tool: "wait" });
    await vi.advanceTimersByTimeAsync(1500);
    await vi.advanceTimersByTimeAsync(16000);
    expect(narrated().map((e) => (e as { text: string }).text)).toEqual([
      "Moment, ich schau mal nach.", "Ein kleinen Moment noch.", "Ich hab’s gleich.",
    ]);
    await emit({ type: "tool_done", id: "long" });
    await vi.advanceTimersByTimeAsync(20000);
    expect(narrated()).toHaveLength(3);
  } finally { random.mockRestore(); vi.useRealTimers(); }
});

test("a short completed tool, terminal ACP update and run end leave no stale narration", async () => {
  vi.useFakeTimers();
  try {
    const a = harness();
    await a.emit({ type: "tool_start", id: "short", tool: "read" });
    await a.emit({ type: "tool_done", id: "short" });
    await vi.advanceTimersByTimeAsync(3000);
    expect(a.narrated()).toHaveLength(0);
    const b = harness();
    await b.emit({ type: "acp_tool_call", call: { id: "acp", kind: "read", title: "read", status: "in_progress", locations: [], content: [] } });
    await b.emit({ type: "acp_tool_update", delta: { id: "acp", status: "completed" } });
    await vi.advanceTimersByTimeAsync(3000);
    expect(b.narrated()).toHaveLength(0);
    const c = harness();
    await c.emit({ type: "tool_start", id: "run", tool: "read" });
    await c.emit({ type: "done" });
    await vi.advanceTimersByTimeAsync(3000);
    expect(c.narrated()).toHaveLength(0);
  } finally { vi.useRealTimers(); }
});

test("agent text since tool start suppresses narration; abort kills it", async () => {
  vi.useFakeTimers();
  const a = harness();
  await a.emit({ type: "tool_start", id: "1", tool: "Read" });
  await a.emit({ type: "text_delta", text: "Let me check that file." });
  await vi.advanceTimersByTimeAsync(2000);
  expect(a.narrated()).toHaveLength(0);

  const b = harness();
  await b.emit({ type: "tool_start", id: "1", tool: "Read" });
  b.ac.abort();
  await vi.advanceTimersByTimeAsync(2000);
  expect(b.narrated()).toHaveLength(0);
  vi.useRealTimers();
});

test("throttle: min gap and max lines per turn hold", async () => {
  vi.useFakeTimers();
  const { emit, narrated } = harness();
  // 10 back-to-back slow tools — only the first fires inside the 8s gap window.
  for (let i = 0; i < 2; i++) {
    await emit({ type: "tool_start", id: String(i), tool: `Tool${i}` });
    await vi.advanceTimersByTimeAsync(1600);
  }
  expect(narrated()).toHaveLength(1);
  // After the gap passes, the next slow tool narrates again — up to 4 total.
  for (let i = 2; i < 12; i++) {
    await vi.advanceTimersByTimeAsync(8000);
    await emit({ type: "tool_start", id: String(i), tool: `Tool${i}` });
    await vi.advanceTimersByTimeAsync(1600);
  }
  expect(narrated().length).toBe(4);
  vi.useRealTimers();
});

test("narration is ON by default: only an explicit \"0\" disables it", async () => {
  const { narrationEnabled } = await import("./narrator.ts");
  expect(narrationEnabled(undefined)).toBe(true); // never touched
  expect(narrationEnabled("")).toBe(true);        // legacy "off" empty-string default → now on
  expect(narrationEnabled("1")).toBe(true);       // explicitly on
  expect(narrationEnabled("0")).toBe(false);      // explicitly off
});

// ── commentary gate ──────────────────────────────────────────────────────────
function gateHarness() {
  const out: SseEvent[] = [];
  const ac = new AbortController();
  const gate = createCommentaryGate(async (e) => { out.push(e); }, ac.signal);
  const of = (t: string) => out.filter((e) => e.type === t).map((e) => (e as { text: string }).text);
  return { out, ac, gate, of };
}

test("gate: opening line + final answer spoken; mid-work commentary → reasoning", async () => {
  const { gate, of } = gateHarness();
  await gate.emit({ type: "text_delta", text: "Let me take a look." });     // opening — spoken live
  await gate.emit({ type: "tool_start", id: "1", tool: "read" });
  await gate.emit({ type: "text_delta", text: "Checking the parser now." }); // commentary — not spoken
  await gate.emit({ type: "acp_tool_call", call: { id: "2", kind: "read", title: "cat x", status: "in_progress", locations: [], content: [] } as never });
  await gate.emit({ type: "text_delta", text: "Here's the summary." });      // final — buffered
  await gate.flush();
  expect(of("text_delta")).toEqual(["Let me take a look.", "Here's the summary."]);
  expect(of("reasoning_delta")).toEqual(["Checking the parser now."]);
});

test("gate: pure chat (no tools) is spoken as it streams", async () => {
  const { gate, of } = gateHarness();
  await gate.emit({ type: "text_delta", text: "Hey — " });
  await gate.emit({ type: "text_delta", text: "all good." });
  await gate.flush();
  expect(of("text_delta")).toEqual(["Hey — ", "all good."]);
  expect(of("reasoning_delta")).toEqual([]);
});

test("gate: abort drops the buffered final answer (barge-in safety)", async () => {
  const { gate, ac, of } = gateHarness();
  await gate.emit({ type: "tool_start", id: "1", tool: "read" });
  await gate.emit({ type: "text_delta", text: "partial answer the user cut off" });
  ac.abort();
  await gate.flush();
  expect(of("text_delta")).toEqual([]);
});
