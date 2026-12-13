"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, Copy, Terminal } from "lucide-react";
import { cn } from "@/lib/cn";
import { toast } from "@/lib/toast";
import { Disclosure, Swap, Tooltip } from "@/components/ui";

export function CopyButton({ text, label = "Copy message", className }: { text: string; label?: string; className?: string }) {
  const [ok, setOk] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!text.trim()) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      clearTimeout(timer.current);
      setOk(true);
      timer.current = window.setTimeout(() => setOk(false), 1400);
    } catch {
      setOk(false);
      toast("Couldn’t copy to the clipboard.");
    }
  }

  return (
    <Tooltip label={ok ? "Copied" : label} className={cn("w-fit", className)}>
      <button type="button" aria-label={ok ? "Copied" : label} onClick={copy}
        className="grid size-7 place-items-center rounded-md text-faint transition hover:bg-foreground/10 hover:text-foreground">
        <Swap id={ok ? "ok" : "copy"}>{ok ? <Check className="ol-pop size-4 text-success" /> : <Copy className="size-3.5" />}</Swap>
      </button>
    </Tooltip>
  );
}

export function CommandRow({ command, running, status, children }: {
  command: string; running: boolean; status?: ReactNode; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const name = command.trim().split(/\s+/, 1)[0] || "Terminal";
  return (
    <div className="min-w-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
        className="flex min-h-8 w-full min-w-0 items-center gap-2 text-left text-label text-muted-foreground hover:text-foreground">
        <Terminal aria-hidden className="size-3.5 shrink-0" />
        <span className={cn("min-w-0 truncate", running && "arc-shimmer activity-sweep")}>{name}</span>
        {status}
        <ChevronRight aria-hidden className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")} />
      </button>
      <Disclosure open={open}>
        <div className="min-w-0 pb-1 pl-5.5">
          <pre className="whitespace-pre-wrap font-mono text-caption [overflow-wrap:anywhere]">{command}</pre>
          <CopyButton text={command} label="Copy command" />
          {children}
        </div>
      </Disclosure>
    </div>
  );
}
