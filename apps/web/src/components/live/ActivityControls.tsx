"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Brain, ChevronRight, Copy, Sparkles, Terminal } from "lucide-react";
import { cn } from "@/lib/cn";
import { toast } from "@/lib/toast";
import { motion, useReducedMotion } from "motion/react";
import { Disclosure, Tooltip } from "@/components/ui";

import { waveGradient, waveInk, waveMotion, wavePause, waveSize, type WavePhase, type WaveTone } from "./activityWave";

const InsideTerminal = createContext(false);
const icons = { thinking: Sparkles, reasoning: Brain, terminal: Terminal };

export function SweepLabel({ text, active, tone, transient = false }: {
  text: string; active: boolean; tone: WaveTone; transient?: boolean;
}) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<WavePhase | null>(active && !reduced ? "intro" : null);
  const started = useRef(!!phase);
  const label = useRef<HTMLSpanElement>(null);
  const Icon = icons[tone];

  useEffect(() => {
    if (reduced) { setPhase(null); return; }
    if (!active || phase) return;
    const next = window.setTimeout(() => {
      setPhase(started.current ? "forward" : "intro");
      started.current = true;
    }, started.current ? wavePause : 0);
    return () => clearTimeout(next);
  }, [active, phase, reduced]);

  // A new row may start while this one finishes its current pass.
  useLayoutEffect(() => {
    const node = label.current;
    if (!node || !phase || reduced) return;
    const svg = node.querySelector("svg")!;
    const icon = node.querySelector<HTMLElement>(".activity-icon")!;
    const mask = 'url("data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)) + '")';
    icon.style.maskImage = mask;
    icon.style.webkitMaskImage = mask;
    const { frames, duration } = waveMotion(phase);
    const animate = (layer: HTMLElement) => {
      layer.style.backgroundImage = waveGradient(tone, phase === "intro");
      return layer.animate(frames, { duration, fill: "both" });
    };
    const iconRun = animate(icon);
    const textRun = animate(node.querySelector<HTMLElement>(".activity-text")!);
    textRun.onfinish = () => setPhase(tone === "thinking" && phase !== "return" ? "return" : null);
    return () => {
      textRun.onfinish = null;
      textRun.cancel();
      iconRun.cancel();
    };
  }, [phase, tone, reduced]);

  const moving = !!phase && !reduced;
  if (!active && transient && !moving) return null;
  return (
    <span ref={label} className="relative inline-flex w-fit min-w-0 max-w-full items-center"
      style={{ fontSize: waveSize, color: waveInk }}>
      <Icon aria-hidden className={moving ? "absolute opacity-0 pointer-events-none" : "mr-[.3em] size-[.94em] shrink-0"} />
      {moving && <span aria-hidden className="activity-icon" />}
      <span className={moving ? "activity-text truncate" : "truncate"}>{text}</span>
    </span>
  );
}

export function UserBubble({ text, className, children }: { text: string; className: string; children?: ReactNode }) {
  const [flight, setFlight] = useState<{ id: number; text: string } | null>(null);
  const reduce = useReducedMotion();
  const shape = cn("relative whitespace-pre-wrap rounded-xl rounded-br-md px-3 py-1.5 text-body [overflow-wrap:anywhere]", className, text && "pr-5");
  return (
    <div className="relative max-w-[85%]">
      <div className={shape}>
        {children}{text}
        <CopyButton text={text} onCopied={() => setFlight({ id: performance.now(), text })} />
      </div>
      {flight && <motion.div key={flight.id} aria-hidden inert
        className={cn(shape, "pointer-events-none absolute inset-0 z-10")}
        initial={{ opacity: 1, y: 0, filter: "brightness(1)" }}
        animate={{ opacity: [1, 1, 0], y: [0, 0, reduce ? 0 : -38], filter: ["brightness(1)", "brightness(1.85)", "brightness(1.1)"] }}
        transition={{ duration: reduce ? 0.32 : 0.85, times: [0, 0.18, 1], ease: "easeOut" }}
        onAnimationComplete={() => setFlight(current => current === flight ? null : current)}>
        {children}{flight.text}
      </motion.div>}
    </div>
  );
}

// Animate a non-interactive snapshot so the original stays readable and
// neither the transcript height nor the reader’s scroll position changes.
function liftCopy(source: HTMLElement, reduced: boolean) {
  const box = source.getBoundingClientRect();
  const echo = source.cloneNode(true) as HTMLElement;
  echo.querySelectorAll("[data-copy-control], [data-copy-echo]").forEach(node => node.remove());
  echo.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
  echo.removeAttribute("id");
  echo.setAttribute("aria-hidden", "true");
  echo.dataset.copyEcho = "";
  echo.inert = true;
  const style = getComputedStyle(source);
  Object.assign(echo.style, {
    position: "fixed", left: box.left + "px", top: box.top + "px", width: box.width + "px",
    height: box.height + "px", margin: "0", maxWidth: "none", pointerEvents: "none",
    color: style.color, font: style.font, zIndex: "9999", overflow: "hidden",
  });
  document.body.append(echo);
  echo.scrollTop = source.scrollTop;
  const animation = echo.animate([
    { opacity: 0.75, transform: "translateY(0)", filter: "brightness(1)" },
    { opacity: 1, transform: "translateY(0)", filter: "brightness(1.7)", offset: 0.18 },
    { opacity: 0, transform: reduced ? "none" : "translateY(-28px)", filter: "brightness(1.1)" },
  ], { duration: reduced ? 320 : 850, easing: "ease-out" });
  animation.onfinish = animation.oncancel = () => echo.remove();
}

export function CopyButton({ text, label = "Copy message", className, onCopied }: {
  text: string | (() => string); label?: string; className?: string; onCopied?: () => void;
}) {
  const reduced = useReducedMotion();
  if (useContext(InsideTerminal) || (typeof text === "string" && !text.trim())) return null;

  async function copy(event: React.MouseEvent<HTMLButtonElement>) {
    const source = event.currentTarget.closest<HTMLElement>("[data-copy-block]");
    try {
      await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
    } catch {
      toast("Couldn’t copy to the clipboard.");
      return;
    }
    if (onCopied) onCopied();
    else if (source?.isConnected) liftCopy(source, !!reduced);
  }

  if (onCopied) return (
    <button type="button" aria-label={label} onClick={copy}
      className="absolute bottom-0 right-0 flex size-8 items-end justify-end rounded-br-md p-1 text-inherit opacity-80 hover:opacity-100">
      <Copy aria-hidden className="size-2" />
    </button>
  );
  return (
    <Tooltip label={label} className={cn("ml-auto flex w-fit leading-none", className)}>
      <button data-copy-control type="button" aria-label={label} onClick={copy}
        className="relative grid size-3 place-items-center text-inherit opacity-80 transition after:absolute after:-inset-2.5 hover:opacity-100">
        <Copy aria-hidden className="size-[9px]" />
      </button>
    </Tooltip>
  );
}

export function CommandRow({ command, running, status, children, copyAll }: {
  command: string; running: boolean; status?: ReactNode; children?: ReactNode; copyAll?: () => string;
}) {
  const [open, setOpen] = useState(false);
  const first = command.trim().split(/\s+/, 1)[0] ?? "";
  const name = /^\p{L}[\p{L}\p{N}._-]*$/u.test(first) ? first : "Shell";
  return (
    <div className="min-w-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
        className="flex min-h-7 w-full min-w-0 items-center gap-1.5 text-left text-label text-muted-foreground hover:text-foreground">
        <SweepLabel text={name} active={running} tone="terminal" />
        <ChevronRight aria-hidden className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")} />
        {status}
      </button>
      <Disclosure open={open}>
        <div data-copy-block className="min-w-0 pb-1 pl-5 text-muted-foreground">
          <pre className="whitespace-pre-wrap font-mono text-caption [overflow-wrap:anywhere]">{command}</pre>
          <InsideTerminal.Provider value>{children}</InsideTerminal.Provider>
          <CopyButton text={copyAll ?? command} label="Copy entire terminal" className="mt-0.5" />
        </div>
      </Disclosure>
    </div>
  );
}
