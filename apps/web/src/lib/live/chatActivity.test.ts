import { describe, expect, it } from "vitest";
import type { Part } from "@/lib/chatStore";
import type { ToolCallState } from "@openlive/shared";
import { activeStep, groupTurnParts, workSummary } from "./chatActivity";

const call = (id: string, kind: ToolCallState["kind"], status: ToolCallState["status"] = "completed"): ToolCallState =>
  ({ id, title: id, kind, status, content: [], locations: [] });
const acp = (id: string, kind: ToolCallState["kind"], status?: ToolCallState["status"]): Part =>
  ({ kind: "acp_tool", call: call(id, kind, status) });
const tool = (name: string, done = true, summary?: string): Part => ({ kind: "tool", tool: name, summary, done });
const think = (text: string): Part => ({ kind: "reasoning", text });
const say = (text: string): Part => ({ kind: "text", text });

describe("groupTurnParts", () => {
  it("folds every work part of a turn into one group before the answer", () => {
    const blocks = groupTurnParts([think("hmm"), acp("r1", "read"), tool("shell"), think("again"), acp("e1", "edit"), say("Done.")]);
    expect(blocks.map((b) => b.kind)).toEqual(["work", "text"]);
    expect(blocks[0]!.kind === "work" && blocks[0]!.parts.length).toBe(5);
  });

  it("keeps a spoken preamble ahead of the group and the answer after it", () => {
    const blocks = groupTurnParts([say("Let me check."), acp("r1", "read"), say("Found it.")]);
    expect(blocks.map((b) => b.kind)).toEqual(["text", "work", "text"]);
  });

  it("leaves turns without work as plain text", () => {
    expect(groupTurnParts([say("Hi."), say(" Bye.")]).map((b) => b.kind)).toEqual(["text", "text"]);
    expect(groupTurnParts([])).toEqual([]);
  });
});

describe("activeStep", () => {
  it("reports live reasoning streaming its text", () => {
    expect(activeStep([think("thinking hard")], true)).toMatchObject({ kind: "reasoning", label: "Reasoning", tone: "reasoning", text: "thinking hard" });
    expect(activeStep([think("thinking hard")], false)).toBeNull();
  });

  it("names the running tool and clears once it is done", () => {
    expect(activeStep([tool("read_file", false, "notes.md")], true)).toMatchObject({ kind: "tool", label: "Reading a file · notes.md…" });
    expect(activeStep([tool("read_file", true)], true)).toBeNull();
    expect(activeStep([acp("x1", "execute", "in_progress")], true)).toMatchObject({ kind: "acp_tool", label: "Running: x1" });
    expect(activeStep([acp("x1", "read")], true)).toBeNull();
  });

  it("reports nothing before any part or once the answer is being written", () => {
    expect(activeStep([], true)).toBeNull();
    expect(activeStep([think("x"), say("Answer")], true)).toBeNull();
  });
});

describe("workSummary", () => {
  it("summarizes finished tools, listing the steps and how long they took", () => {
    expect(workSummary([acp("a", "read"), acp("b", "read")], 0, 2300)).toBe("Read 2 files · 2 steps · 2.3s");
    expect(workSummary([tool("web_search")], 0, 400)).toBe("Searched 1 time · 0.4s");
  });

  it("calls reasoning-only work thinking", () => {
    expect(workSummary([think("x")], 0, 185_000)).toBe("Thought for 3m 5s");
    expect(workSummary([think("x")])).toBe("Reasoning");
  });
});
