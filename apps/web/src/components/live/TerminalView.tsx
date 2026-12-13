"use client";

import { CopyButton } from "./ActivityControls";
import { memo } from "react";
import { useLiveStore } from "@/lib/live/liveStore";
import { cn } from "@/lib/cn";

// Command output inside a tool call. Live sessions stream into
// liveStore.terminals (term_output events); reopened transcripts fall back to
// the output snapshotted into the tool call at persist time.
export const TerminalView = memo(function TerminalView({ terminalId, snapshotOutput, snapshotExit }: {
  terminalId: string; snapshotOutput?: string; snapshotExit?: number | null;
}) {
  const live = useLiveStore((s) => s.terminals[terminalId]);
  const output = live?.output || snapshotOutput || "";
  const exitCode = live?.exitCode !== undefined ? live.exitCode : snapshotExit;
  const truncated = live?.truncated ?? false;
  const running = live !== undefined && live.exitCode === undefined;

  return (
    <div data-copy-block className="overflow-hidden rounded-lg bg-surface shadow-xs">
      {truncated && <div className="border-b border-border/60 px-2.5 py-1 text-caption text-faint">Earlier output truncated</div>}
      <pre className=" whitespace-pre-wrap [overflow-wrap:anywhere] p-2.5 font-mono text-caption leading-relaxed text-foreground">
        {output || (running ? "…" : "")}
      </pre>
      <CopyButton text={output} label="Copy terminal output" />
      {exitCode != null && (
        <div className={cn(
          "border-t border-border/60 px-2.5 py-1 text-caption",
          exitCode === 0 ? "text-success" : "text-destructive",
        )}>
          exited with code {exitCode}
        </div>
      )}
    </div>
  );
});
