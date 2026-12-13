"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, Copy, Terminal } from "lucide-react";
import { cn } from "@/lib/cn";
import { toast } from "@/lib/toast";
import { useReducedMotion } from "motion/react";
import { Disclosure, Swap, Tooltip } from "@/components/ui";

const InsideTerminal = createContext(false);
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const travel = 440;
const tail = 260;
const pause = 2000;

/** Each row owns one finite pass. Going idle cancels only the next pass. */
export function SweepLabel({ text, active, tone, transient = false }: {
  text: string; active: boolean; tone: "thinking" | "reasoning" | "terminal"; transient?: boolean;
}) {
  const reduced = useReducedMotion();
  const [pass, setPass] = useState(active && !reduced ? 1 : 0);
  const [resting, setResting] = useState(!active || !!reduced);
  useEffect(() => {
    if (!active || !resting || reduced) return;
    const next = window.setTimeout(() => {
      setResting(false);
      setPass(n => n + 1);
    }, pass ? pause : 0);
    return () => clearTimeout(next);
  }, [active, resting, reduced, pass]);

  if (!active && transient && (resting || reduced)) return null;
  if (resting || reduced) return <span className="min-w-0 truncate text-muted-foreground">{text}</span>;
  const letters = Array.from(segmenter.segment(text), item => item.segment);
  return (
    <span key={pass} className={cn("activity-wave min-w-0 truncate", "wave-" + tone)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>{letters.map((letter, index) => (
        <span key={index} className={pass === 1 ? "wave-write" : "wave-repeat"}
          onAnimationEnd={index === letters.length - 1 ? () => setResting(true) : undefined}
          style={{ animationDelay: (index * travel / Math.max(1, letters.length - 1)) + "ms", animationDuration: tail + "ms" }}>
          {letter}
        </span>
      ))}</span>
    </span>
  );
}

export function CopyButton({ text, label = "Copy message", className }: { text: string | (() => string); label?: string; className?: string }) {
  const [ok, setOk] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (useContext(InsideTerminal) || (typeof text === "string" && !text.trim())) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
      clearTimeout(timer.current);
      setOk(true);
      timer.current = window.setTimeout(() => setOk(false), 1400);
    } catch {
      setOk(false);
      toast("Couldn’t copy to the clipboard.");
    }
  }

  return (
    <Tooltip label={ok ? "Copied" : label} className={cn("flex w-fit leading-none", className)}>
      <button type="button" aria-label={ok ? "Copied" : label} onClick={copy}
        className="relative grid size-[18px] place-items-center rounded-sm after:absolute after:-inset-1 text-faint transition hover:bg-foreground/10 hover:text-foreground">
        <Swap id={ok ? "ok" : "copy"}>{ok ? <Check className="ol-pop size-3.5 text-success" /> : <Copy className="size-3" />}</Swap>
      </button>
    </Tooltip>
  );
}

export function CommandRow({ command, running, status, children, copyAll }: {
  command: string; running: boolean; status?: ReactNode; children?: ReactNode; copyAll?: () => string;
}) {
  const [open, setOpen] = useState(false);
  const name = command.trim().split(/\s+/, 1)[0] || "Terminal";
  return (
    <div className="min-w-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
        className="flex min-h-8 w-full min-w-0 items-center gap-2 text-left text-label text-muted-foreground hover:text-foreground">
        <Terminal aria-hidden className="size-3.5 shrink-0" />
        <SweepLabel text={name} active={running} tone="terminal" />
        {status}
        <ChevronRight aria-hidden className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")} />
      </button>
      <Disclosure open={open}>
        <div className="min-w-0 pb-1 pl-5.5">
          <pre className="whitespace-pre-wrap font-mono text-caption [overflow-wrap:anywhere]">{command}</pre>
          <InsideTerminal.Provider value>{children}</InsideTerminal.Provider>
          <CopyButton text={copyAll ?? command} label="Copy entire terminal" className="mt-0.5" />
        </div>
      </Disclosure>
    </div>
  );
}
