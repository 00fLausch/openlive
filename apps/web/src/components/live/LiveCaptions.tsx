"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { captionWords } from "@openlive/shared/speech/timing";
import { useLiveStore } from "@/lib/live/liveStore";
import { cn } from "@/lib/cn";

type Line = {
  id: string;
  letters: { char: string; word: number; delay: number }[];
  heard: number;
  fade?: { delay: number; duration: number };
};
const segmenter = new Intl.Segmenter("de", { granularity: "grapheme" });

/** Each slot owns its exit. A new line waits only for that slot, never for the
 * other two, even across a sentence boundary or an updated speech clock. */
function CaptionLine({ line, compact }: { line: Line | null; compact: boolean }) {
  const duration = compact ? 3.65 : 3.15;
  const times = compact ? [0, 0.045, 0.58, 1] : [0, 0.165 / duration, 1.85 / duration, 1];
  const reduce = useReducedMotion();
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = el.current;
    if (!row) return;
    const fit = () => {
      const content = row.firstElementChild as HTMLElement | null;
      if (content) content.style.transform = "scale(" + Math.min(1, row.clientWidth / Math.max(1, content.offsetWidth)) + ")";
    };
    const observer = new ResizeObserver(fit);
    const changes = new MutationObserver(fit);
    changes.observe(row, { childList: true });
    observer.observe(row);
    fit();
    return () => { observer.disconnect(); changes.disconnect(); };
  }, []);
  return (
    <div ref={el} className="flex h-1/3 items-center justify-center overflow-hidden">
      <AnimatePresence mode="wait">
        {line && <motion.span key={line.id} className="shrink-0 whitespace-pre" initial="hidden" animate="spoken" exit="leave"
          style={line.fade && !reduce ? {
            opacity: 0,
            transition: `opacity ${line.fade.duration}ms ease-in-out ${line.fade.delay}ms`,
          } : undefined}>
          {line.letters.map(({ char, word, delay }, index) => {
            if (word > line.heard) return <span key={index} className="invisible">{char}</span>;
            return <motion.span key={index} variants={{
              hidden: { opacity: 0 },
              spoken: reduce ? { opacity: [1, 0], transition: { delay: duration, duration: 0 } } : {
                opacity: [0, 1, 1, 0],
                transition: { delay, duration, times, ease: "easeOut" },
              },
              leave: { opacity: 0, transition: { duration: reduce ? 0 : 0.16, delay: reduce ? 0 : index * 0.004 } },
            }}>{char}</motion.span>;
          })}
        </motion.span>}
      </AnimatePresence>
    </div>
  );
}

function AgentLines({ compact }: { compact: boolean }) {
  const text = useLiveStore(s => s.agentCaption);
  const started = useLiveStore(s => s.agentCaptionStart);
  const times = useLiveStore(s => s.agentCaptionAt);
  const measure = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<(Line | null)[]>([null, null, null]);
  const cursor = useRef({ phrase: -1, nextWord: 0, slot: 0, lastLine: 0, row: "" });
  const units = captionWords(text);
  const words = units.map(([a, b]) => text.slice(a, b));
  useLayoutEffect(() => {
    const box = measure.current;
    if (!box || !text) {
      setLines([null, null, null]);
      cursor.current = { phrase: -1, nextWord: 0, slot: 0, lastLine: 0, row: "" };
      return;
    }
    const state = cursor.current;
    if (state.phrase !== started) {
      state.phrase = started;
      state.nextWord = 0;
      if (started - state.lastLine > 4000) state.slot = 0;
    }
    const spans = Array.from(box.children) as HTMLElement[];
    const onset = (i: number) => times[i] ?? (times.at(-1) ?? 0) + Math.max(0, i - Math.max(0, times.length - 1)) * 265;
    let timer: number;
    const next = () => {
      const first = state.nextWord;
      if (first >= spans.length) return;
      const wait = started + onset(first) - performance.now();
      // A tentative voice interruption parks future onsets at Infinity. The
      // next timing update resumes this effect without a busy timer.
      if (!Number.isFinite(wait)) return;
      if (wait > 8) { timer = window.setTimeout(next, wait); return; }
      const top = spans[first]!.offsetTop;
      let from = first;
      while (from > 0 && spans[from - 1]!.offsetTop === top) from--;
      const id = started + "-" + from;
      const isNew = state.row !== id;
      if (isNew) {
        state.row = id;
        state.slot = (state.slot + 1) % 3;
      }
      const slot = (state.slot + 2) % 3;
      const letters: Line["letters"] = [];
      let end = first;
      if (isNew) {
        // Reserve the entire line before the first letter. Centering therefore
        // never shifts already visible words as the voice progresses.
        for (let i = first; i < spans.length && spans[i]!.offsetTop === top; i++) {
          end = i + 1;
          const glyphs = Array.from(segmenter.segment(spans[i]!.textContent!.trimEnd()), x => x.segment);
          const duration = onset(i + 1) - onset(i);
          const step = Math.min(44, Math.max(8, (Number.isFinite(duration) ? duration : 265) / Math.max(1, glyphs.length)));
          if (i > first && /\s/u.test(text.slice(units[i-1]![1], units[i]![0]))) letters.push({ char: " ", word: i, delay: 0 });
          glyphs.forEach((char, n) => letters.push({ char, word: i, delay: n * step / 1000 }));
        }
      }
      state.nextWord++;
      state.lastLine = performance.now();
      // Only start retiring a line once the next one is actually spoken.
      // A paused or final line keeps its own per-letter fade as a fallback.
      const spanMs = onset(end) - onset(first);
      const pace = Number.isFinite(spanMs) ? spanMs : (end - first) * 265;
      const fade = {
        delay: Math.min(1100, Math.max(300, pace * 0.4)),
        duration: Math.min(1300, Math.max(550, pace * 0.85)),
      };
      setLines(prev => prev.map((old, i) => {
        if (i === slot) return { id, letters: isNew ? letters : old!.letters, heard: first };
        if (isNew && !compact && old && i === (slot + 2) % 3) return { ...old, fade };
        return old;
      }));
      timer = window.setTimeout(next, 0);
    };
    next();
    return () => clearTimeout(timer);
  }, [started, text, times, compact]);
  return <>
    <div ref={measure} className="invisible absolute inset-x-0 top-0 flex flex-wrap justify-center" aria-hidden>
      {words.map((word, i) => <span className="shrink-0 whitespace-pre" key={i}>{word}{/\s/u.test(text.slice(units[i]![1], units[i + 1]?.[0])) ? " " : ""}</span>)}
    </div>
    <div aria-hidden className="h-full">{lines.map((line, i) => <CaptionLine key={i} line={line} compact={compact} />)}</div>
    <span className="sr-only" aria-live="polite">{text}</span>
  </>;
}

function ToolNotice() {
  const reduce = useReducedMotion();
  const [notice, setNotice] = useState<{ text: string; at: number } | null>(null);
  useEffect(() => {
    let timer: number;
    const show = (text: string) => {
      if (!text) return;
      clearTimeout(timer);
      setNotice({ text, at: performance.now() });
      timer = window.setTimeout(() => setNotice(null), 2550);
    };
    show(useLiveStore.getState().toolStatus);
    const off = useLiveStore.subscribe((s, prev) => {
      if (s.toolStatus !== prev.toolStatus) show(s.toolStatus);
    });
    return () => { off(); clearTimeout(timer); };
  }, []);
  return <div role="status" className="flex h-9 w-full shrink-0 items-center justify-center">
    <AnimatePresence mode="wait">
      {notice && <motion.div key={notice.at} initial={{ opacity: 0, y: reduce ? 0 : 4 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: reduce ? 0 : -4 }} transition={{ duration: reduce ? 0 : 0.24 }}
        className="flex max-w-full items-center gap-2 rounded-full border border-foreground/15 bg-foreground/5 px-3 py-1 text-caption text-muted-foreground">
        <span className="size-1.5 shrink-0 rounded-full bg-accent" />
        <span className="truncate">{notice.text}</span>
      </motion.div>}
    </AnimatePresence>
  </div>;
}

export function Caption({ compact = false }: { compact?: boolean }) {
  return <div className={cn("flex w-full shrink-0 flex-col items-center gap-1 px-4 text-center antialiased",
    compact ? "max-w-xl" : "mt-[clamp(2rem,8cqh,4.5rem)] max-w-[min(26rem,84%)] [@container_stage_(max-height:28rem)]:mt-3")}>
    <div style={{ fontFamily: "var(--font-live-caption), sans-serif" }}
      className={cn("relative w-full overflow-hidden font-medium tracking-normal text-foreground",
        compact ? "h-[5.25rem] text-[1.32rem] leading-7" : "h-[6.75rem] text-[1.75rem] leading-9")}>
      <AgentLines compact={compact} />
    </div>
    <ToolNotice />
  </div>;
}

export function UserCaption({ compact = false }: { compact?: boolean }) {
  const reduce = useReducedMotion();
  const listening = useLiveStore(s => s.phase === "listening" && !s.permission && !s.elicitation);
  const partial = useLiveStore(s => s.userPartial && !s.permission && !s.elicitation ? s.userCaption : "");
  const sent = useLiveStore(s => s.sentSpeech);
  const [flight, setFlight] = useState<typeof sent>();
  const last = useRef(sent);
  useLayoutEffect(() => {
    if (!sent || sent === last.current) return;
    last.current = sent;
    setFlight(sent);
  }, [sent]);
  const bubble = cn("absolute bottom-0 flex max-w-[96%] flex-col justify-end overflow-hidden rounded-[1.2rem] rounded-br-md border border-accent/30 bg-accent/10 px-4 py-1.5 text-center text-foreground shadow-sm antialiased",
    compact ? "max-h-[3.4rem] text-[0.92rem] leading-5" : "max-h-[4rem] text-[1.06rem] leading-6");
  return <div className={cn("relative flex w-full max-w-xl shrink-0 justify-center", compact ? "h-14" : "h-16")} aria-live="polite">
    {(partial || listening) && <motion.div className={bubble} initial={reduce ? false : { opacity: 0, y: 5, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.18 }}>
      <span className="flex max-h-[2lh] shrink-0 flex-col justify-end overflow-hidden [overflow-wrap:anywhere]">{partial || "…"}</span>
    </motion.div>}
    {flight && <motion.div key={flight.at} className={bubble} aria-hidden
      initial={{ y: 0, opacity: 1 }} animate={{ y: reduce ? 0 : compact ? -38 : -58, opacity: 0 }}
      transition={{ duration: reduce ? 0.12 : 1.15, ease: "linear" }}
      onAnimationComplete={() => setFlight(current => current === flight ? undefined : current)}>
      <span className="flex max-h-[2lh] shrink-0 flex-col justify-end overflow-hidden [overflow-wrap:anywhere]">{flight.text}</span>
    </motion.div>}
  </div>;
}
