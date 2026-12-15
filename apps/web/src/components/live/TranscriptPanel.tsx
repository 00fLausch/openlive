"use client";

import { memo, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useShallow } from "zustand/react/shallow";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertCircle, ArrowDown, Check, Download, Image as ImageIcon, Keyboard, ListTodo, Loader2, PanelRightClose } from "lucide-react";
import { useChat, type ChatMsg, type Part } from "@/lib/chatStore";
import { usePresence } from "@/lib/usePopIn";
import { useLiveStore } from "@/lib/live/liveStore";
import { toolMeta as meta } from "@/lib/live/toolMeta";
import { cn } from "@/lib/cn";

import { CommandRow, CopyButton, SweepLabel, UserBubble } from "./ActivityControls";
import { useMotionTokens } from "@/lib/motion";
import { Disclosure, Button, SidePanelHeader, sidePanel, Tooltip } from "@/components/ui";
import { ToolGlyph } from "./ToolGlyph";
import { ToolCallCard } from "./ToolCallCard";
import { Composer, type ComposerHandle } from "./Composer";
import { activeStep, groupTurnParts, workStart, workSummary, type WorkPart } from "@/lib/live/chatActivity";

// The running conversation, beside the orb. Assistant turns render as they
// happened — a collapsible "work" block (reasoning + tools, interleaved) followed
// by the spoken answer, filled word-by-word in lockstep with the VOICE (see
// useLiveSession) so it always shows exactly what was said. Full-size and closable,
// with a composer at the foot for typing mid-call.
export function TranscriptPanel({ open, chatId, onClose, onSendAside, onNotForYou }: {
  open: boolean; chatId: string; onClose: () => void; onSendAside?: (id: string) => void; onNotForYou?: (id: string) => void;
}) {
  const msgs = useChat(chatId);
  const { userCaption, userPartial, todos, queue } = useLiveStore(useShallow((s) => ({
    userCaption: s.userCaption, userPartial: s.userPartial, todos: s.todos, queue: s.typedQueue,
  })));
  const scroller = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const composer = useRef<ComposerHandle>(null);
  const { reduce, smooth, fade, exit: leave } = useMotionTokens();
  // Messages already here when the panel opened arrive with it; only later ones rise in.
  const [firstCount] = useState(msgs.length);

  // Slides in from the right edge on open and back out on close before unmounting.
  const mounted = usePresence(asideRef, open, { x: 24 });

  // Follow new words only while the reader is already at the bottom; scrolling
  // up to reread must not get yanked back on every word. Anything that grows the
  // feed (a word, a terminal line, a card opening) or shrinks the view (the
  // composer growing, a resize) keeps a pinned reader at the end. O(1) per change.
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    setAway(!pinned.current);
  };
  useLayoutEffect(() => {
    const el = scroller.current, body = feed.current;
    if (!mounted || !el || !body) return;
    el.scrollTop = el.scrollHeight;
    const ro = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
      else setAway(el.scrollHeight - el.scrollTop - el.clientHeight >= 48);
    });
    ro.observe(body);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mounted]);
  const toLatest = () => {
    pinned.current = true;
    setAway(false);
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  };

  if (!mounted) return null;
  const empty = msgs.length === 0 && queue.length === 0 && !(userPartial && userCaption);

  return (
    <aside ref={asideRef} aria-label="Activity"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={(e) => { e.preventDefault(); composer.current?.addFiles(Array.from(e.dataTransfer.files)); }}
      className={cn(sidePanel(false), "absolute inset-0 z-40 overflow-hidden rounded-none bg-background [overflow-wrap:anywhere]")}>
      <SidePanelHeader title="Activity">
        {msgs.length > 0 && (
          <Tooltip label="Export transcript as Markdown"><Button variant="ghost" icon size="sm" onClick={() => exportTranscript(msgs)} aria-label="Export transcript"><Download /></Button></Tooltip>
        )}
        <Tooltip label="Hide activity" keys="T"><Button variant="ghost" icon size="sm" onClick={onClose} aria-label="Hide activity"><PanelRightClose /></Button></Tooltip>
      </SidePanelHeader>
      {todos.length > 0 && <PlanCard todos={todos} />}
      <div className="relative min-h-0 flex-1">
        {/* overflow-anchor off: we pin to the bottom ourselves; browser scroll
            anchoring fights content-visibility height estimates. */}
        <div ref={scroller} onScroll={onScroll} className="openlive-scroll h-full overflow-y-auto [overflow-anchor:none]">
          {/* From the top while it is short, as a chat reads; once it overflows,
              the pin above keeps it at the latest. */}
          <div ref={feed} onClickCapture={event => {
            // Stop following before the disclosure changes the feed height.
            if ((event.target as Element).closest('button[aria-expanded="false"]')) {
              pinned.current = false;
              event.currentTarget.parentElement?.scrollTo({ top: scroller.current?.scrollTop, behavior: "instant" });
            }
          }} className="flex flex-col gap-turn px-5 pb-4 pt-1">
            {empty && <p className="text-label text-muted-foreground">Your conversation will appear here. Talk, or type below.</p>}
            {msgs.map((m, i) => (
              <Message key={m.id} msg={m} fresh={i >= firstCount} streaming={m.role === "assistant" && !m.done && i === msgs.length - 1} onSendAside={onSendAside} onNotForYou={onNotForYou} />
            ))}
            {userPartial && userCaption && (
              <div className="flex flex-col items-end">
                <UserBubble text={userCaption} displayText={<SpokenInput text={userCaption} />} className="bg-accent-soft italic text-muted-strong" />
              </div>
            )}
            <AnimatePresence initial={false}>
              {queue.map((q) => (
                <motion.div key={q.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: leave }} transition={{ ...smooth, opacity: fade }}>
                  <QueuedBubble text={q.text} images={q.images.length} id={q.id} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
        <AnimatePresence>
          {away && (
            <motion.div initial={{ opacity: 0, y: 8, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.94, transition: leave }}
              transition={{ ...smooth, opacity: fade }}
              className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
              <Button size="sm" onClick={toLatest} className="pointer-events-auto border-hairline shadow-pop surface-float">
                <ArrowDown /> Jump to latest
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <Composer ref={composer} onSent={toLatest} />
    </aside>
  );
}

/** A typed message waiting for the reply under way (or the user's own words)
 *  to finish. "Send now" cuts the reply, as speaking over it would. */
function QueuedBubble({ id, text, images }: { id: string; text: string; images: number }) {
  const interrupt = useLiveStore((s) => s.interruptReply);
  const drop = () => { const st = useLiveStore.getState(); st.set({ typedQueue: st.typedQueue.filter((q) => q.id !== id) }); };
  return (
    <div className="flex flex-col items-end gap-1">
      <UserBubble text={text} className="border border-dashed border-border-heavy text-muted-foreground">
        {images > 0 && <span className="mr-1 inline-flex items-center gap-1 text-faint"><ImageIcon className="size-3.5" />{images}</span>}
      </UserBubble>
      <span className="flex items-center gap-2 text-micro text-faint">
        Sends when the reply ends
        {interrupt && <button type="button" onClick={interrupt} className="hit underline-offset-2 hover:text-foreground hover:underline">Send now</button>}
        <button type="button" onClick={drop} className="hit underline-offset-2 hover:text-foreground hover:underline">Remove</button>
      </span>
    </div>
  );
}

// The agent's working plan (ACP plan updates / the built-in update_todos tool),
// pinned above the transcript while a plan is active. Session-scoped — cleared
// on teardown, replaced whole on every update.
function PlanCard({ todos }: { todos: { text: string; done: boolean }[] }) {
  const done = todos.filter((t) => t.done).length;
  return (
    <div className="mx-4 mb-1 shrink-0 rounded-lg bg-card/40 px-2.5 py-2 shadow-xs">
      <div className="flex items-center gap-2 text-caption font-medium text-muted-foreground">
        <ListTodo className="size-3.5 shrink-0 text-accent" />
        Plan
        <span className="ml-auto text-faint">{done}/{todos.length}</span>
      </div>
      <ul className="openlive-scroll mt-1.5 flex max-h-36 flex-col gap-1 overflow-y-auto">
        {todos.map((t, i) => (
          <li key={i} className="flex items-start gap-2 text-label leading-relaxed">
            <span className={cn(
              "mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full border",
              t.done ? "border-accent bg-accent text-accent-foreground" : "border-border-heavy",
            )}>
              {t.done && <Check className="ol-pop size-2.5" strokeWidth={3} />}
            </span>
            <span className={cn(t.done ? "text-faint line-through" : "text-foreground")}>{t.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A voice turn's speaker as shown: "Other voice 2" for the voiceprint's "other 2", else "You". */
const speakerName = (speaker?: string) => (speaker && speaker !== "you" ? speaker.replace(/^other/, "Other voice") : "You");

/** Download the conversation as a Markdown file (agent replies are already
 *  markdown; tool runs become one-liners). */
function exportTranscript(msgs: ChatMsg[]) {
  const lines: string[] = [];
  for (const m of msgs) {
    if (m.role === "user") { lines.push(`**${speakerName(m.speaker)}${m.aside ? " (taken as side talk, not sent)" : m.notForYou ? " (marked not for you)" : ""}:** ${m.text ?? ""}`, ""); continue; }
    const body = m.parts.filter((p) => p.kind === "text").map((p) => (p as { text: string }).text).join("\n").trim();
    const tools = m.parts.filter((p): p is Extract<Part, { kind: "tool" } | { kind: "acp_tool" }> => p.kind === "tool" || p.kind === "acp_tool");
    if (tools.length) lines.push(tools.map((t) => t.kind === "tool"
      ? `> _${meta(t.tool).label}${t.summary ? `: ${t.summary}` : ""}_`
      : `> _${t.call.title}${t.call.status === "failed" ? " (failed)" : ""}_`).join("\n"), "");
    if (body) lines.push(`**Assistant:** ${body}`, "");
  }
  const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `openlive-transcript-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Agent replies are markdown — render them as such (code blocks with a copy
// button, inline code, lists, links, tables via GFM). react-markdown builds
// React elements, so model-authored text can't inject HTML. Memoized: markdown
// parsing is the most expensive thing in this panel — never re-parse unchanged text.
const MarkdownText = memo(function MarkdownText({ text, muted }: { text: string; muted?: boolean }) {
  return (
    <div className={cn("ol-md min-w-0 max-w-full [overflow-wrap:anywhere] leading-relaxed", muted ? "text-label text-muted-foreground" : "text-body text-foreground")}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <>{children}</>, // the code renderer below owns the block chrome
          code: ({ className, children }) => {
            const body = String(children ?? "");
            if (!body.includes("\n") && !className) {
              return <code className="rounded-sm bg-foreground/8 px-1 py-0.5 font-mono text-label">{body}</code>;
            }
            return (
              <span data-copy-block className="group/code relative my-1.5 block overflow-hidden rounded-lg bg-surface shadow-xs">
                <code className="openlive-scroll block whitespace-pre-wrap [overflow-wrap:anywhere] p-2.5 font-mono text-label leading-relaxed">{body}</code>
                <CopyButton text={body.replace(/\n$/, "")} label="Copy code" />
              </span>
            );
          },
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer" className="text-link-foreground underline underline-offset-2">{children}</a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});

const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function useLetterFade(text: string, reverse: boolean, enabled: boolean, preview = "") {
  const reduced = useReducedMotion();
  const line = useRef<HTMLSpanElement>(null);
  const initial = useRef(preview);
  const [finishing, setFinishing] = useState(false);

  useLayoutEffect(() => {
    const node = line.current;
    if (!node) return;
    if (initial.current) {
      node.textContent = initial.current;
      initial.current = "";
    }
    if (reduced) {
      node.textContent = text;
      setFinishing(false);
      return;
    }

    // Preserve letters already fading in, even when ASR corrects the last word.
    const previous = node.textContent ?? "";
    let prefix = previous.length;
    if (!text.startsWith(previous)) {
      prefix = 0;
      for (const { segment } of letters.segment(previous)) {
        if (!text.startsWith(segment, prefix)) break;
        prefix += segment.length;
      }
      let kept = 0;
      for (const child of Array.from(node.childNodes)) {
        const length = child.textContent?.length ?? 0;
        if (kept >= prefix) child.remove();
        else if (kept + length > prefix) child.textContent = child.textContent!.slice(0, prefix - kept);
        kept += length;
      }
    }

    const parts = Array.from(letters.segment(text.slice(prefix)), part => part.segment);
    const stride = Math.max(1, Math.ceil(parts.length / 128));
    const count = Math.ceil(parts.length / stride);
    const step = Math.min(28, 240 / Math.max(1, count - 1));
    // Each new chunk starts immediately, overlapping the preceding fade.
    // Reverse the timing only, never the actual text or reading order.
    for (let i = 0; i < count; i++) {
      const span = document.createElement("span");
      span.textContent = parts.slice(i * stride, (i + 1) * stride).join("");
      node.append(span);
      const delay = (reverse ? count - 1 - i : i) * step;
      span.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay, duration: 360, easing: "cubic-bezier(.22,.1,.32,1)", fill: "backwards",
      });
    }
    const running = node.getAnimations({ subtree: true });
    if (!running.length) {
      node.textContent = text;
      setFinishing(false);
      return;
    }
    setFinishing(true);
    let current = true;
    void Promise.allSettled(running.map(animation => animation.finished)).then(() => {
      if (!current) return;
      node.textContent = text;
      setFinishing(false);
    });
    return () => { current = false; };
  }, [text, enabled, reduced, reverse]);

  return { line, finishing };
}

function SpokenInput({ text, sent = false }: { text: string; sent?: boolean }) {
  const [preview] = useState(() => {
    const speech = useLiveStore.getState().sentSpeech;
    return sent && speech?.text === text ? speech.preview : "";
  });
  const { line } = useLetterFade(text, true, true, preview);
  return <span ref={line} />;
}

function AnswerText({ text, writing }: { text: string; writing: boolean }) {
  const { line, finishing } = useLetterFade(text, false, writing);
  return writing || finishing
    ? <div className="whitespace-pre-wrap text-body text-foreground"><span ref={line} /></div>
    : <><MarkdownText text={text} /><CopyButton text={text} placement="answer" /></>;
}

// Memoized: during the word-by-word voice reveal only ONE message object changes
// per frame (chatStore preserves identities), so the rest skip re-render.
const Message = memo(function Message({ msg, fresh, streaming, onSendAside, onNotForYou }: { msg: ChatMsg; fresh: boolean; streaming: boolean; onSendAside?: (id: string) => void; onNotForYou?: (id: string) => void }) {
  const revealing = useLiveStore(s => s.revealingMessageId === msg.id);
  const rise = fresh && "animate-fade-up";
  if (msg.aside) {
    return (
      <div className={cn("flex flex-col items-end gap-0.5", rise)}>
        <UserBubble text={msg.text} className="border border-dashed border-border text-faint" />
        <span className="text-micro text-faint">
          Taken as side talk, not sent{onSendAside && <> · <button onClick={() => onSendAside(msg.id)} className="hit underline underline-offset-2 hover:text-foreground">Send it</button></>}
        </span>
      </div>
    );
  }
  if (msg.role === "user") {
    const other = msg.speaker && msg.speaker !== "you";
    return (
      <div className={cn("flex flex-col items-end gap-1", rise)}>
        {other && <span className="text-micro text-faint">{speakerName(msg.speaker)}</span>}
        {msg.images && msg.images.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
            {msg.images.map((src, i) => <img key={i} src={src} alt={`Attached image ${i + 1}`} className="max-h-28 max-w-full rounded-lg object-cover shadow-xs" />)}
          </div>
        )}
        <UserBubble text={msg.text} displayText={fresh && !msg.typed && !other ? <SpokenInput text={msg.text} sent /> : undefined}
          className={other ? "bg-foreground/10 text-foreground" : "bg-accent-soft text-foreground"} />
        {msg.typed && <span className="flex items-center gap-1 text-micro text-faint"><Keyboard aria-hidden className="size-3" />Typed</span>}
        {/* Only a turn with a logged judgment: the mark is a training label. */}
        {msg.judged && onNotForYou && (msg.notForYou
          ? <span className="text-micro text-faint">Marked not for you</span>
          : <Tooltip label="This wasn't said to the agent: stops a reply to it and marks it in the judgment log">
              <button onClick={() => onNotForYou(msg.id)} className="hit text-micro text-faint underline-offset-2 hover:text-foreground hover:underline focus-visible:underline">Not for you</button>
            </Tooltip>)}
      </div>
    );
  }

  return (
    <div className={cn("ol-cv flex min-w-0 flex-col gap-0.5", rise)}>
      <SweepLabel text="Thinking…" active={streaming && !msg.parts.length} tone="thinking" transient />
      {groupTurnParts(msg.parts).map((block, i) => {
        if (block.kind === "work") {
          return <WorkGroup key={`work-${i}`} parts={block.parts} streaming={streaming} endedAt={msg.done ? msg.endedAt : undefined} />;
        }
        const part = block.part;
        const live = streaming && part === msg.parts[msg.parts.length - 1];
        const writing = live || (revealing && part === msg.parts[msg.parts.length - 1]);
        return (
          <div data-copy-block key={`text-${i}`} className="min-w-0 w-fit max-w-full pl-[calc(1.24*var(--text-label))] pr-4 text-foreground">
            <AnswerText text={part.text} writing={writing} />
          </div>
        );
      })}
    </div>
  );
});

/** All quiet work of one turn under a single collapsible point. Folded, it
 *  names the step that is running (or what the finished work did); while
 *  reasoning streams, a small live bubble beside it shows the text rolling so
 *  the reader can follow along, and closes by itself when that step ends. */
function WorkGroup({ parts, streaming, endedAt }: { parts: WorkPart[]; streaming: boolean; endedAt?: number }) {
  const [expanded, setExpanded] = useState(false);
  const active = streaming ? activeStep(parts, streaming) : null;
  const hasTools = parts.some((p) => p.kind !== "reasoning");
  const tone = hasTools ? "terminal" : "reasoning";
  const last = parts[parts.length - 1];
  const label = active ? active.label : workSummary(parts, workStart(parts), endedAt);
  return (
    <div className="flex min-w-0 flex-col">
      <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}
        className="flex min-h-7 w-full min-w-0 items-center gap-1.5 text-left text-label text-muted-foreground transition hover:text-foreground">
        <SweepLabel text={label} active={!!active} tone={active?.tone ?? tone} expanded={expanded} />
      </button>
      <LiveBubble text={active?.kind === "reasoning" ? active.text : null} />
      <Disclosure open={expanded}>
        <div className="flex min-w-0 flex-col gap-0.5 pb-1 pl-1">
          {parts.map((part, i) => {
            if (part.kind === "reasoning") return <ReasoningRow key={i} text={part.text} live={!!active && active.kind === "reasoning" && part === last} />;
            if (part.kind === "tool") return <ToolRow key={part.id ?? i} part={part} />;
            return <ToolCallCard key={part.call.id} call={part.call} standalone={part.call.kind === "edit" || part.call.kind === "delete" || part.call.kind === "move"} />;
          })}
        </div>
      </Disclosure>
    </div>
  );
}

/** Eight lines at a time of the reasoning being written right now, quiet grey on
 *  a faint window; follows the tail while it grows and slips away on its own
 *  when the reasoning is done. */
function LiveBubble({ text }: { text: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);
  return (
    <AnimatePresence initial={false}>
      {text != null && (
        <motion.div key="live-reasoning" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden pl-1">
          <div ref={box} aria-live="off"
            className="openlive-scroll my-1 max-h-[12em] overflow-y-auto whitespace-pre-wrap rounded-xl border border-hairline bg-card/30 px-3 py-1.5 text-label leading-[1.5] text-faint shadow-xs [overflow-wrap:anywhere]">
            {text}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ReasoningRow({ text, live }: { text: string; live: boolean }) {
  const [expanded, setOpen] = useState(false);
  return (
    <div className="flex flex-col">
      <button type="button" onClick={() => setOpen(!expanded)} aria-expanded={expanded}
        className="flex min-h-7 items-center gap-1.5 text-left text-label text-muted-foreground transition hover:text-foreground">
        <SweepLabel text="Reasoning" active={live} tone="reasoning" expanded={expanded} />
      </button>
      <Disclosure open={expanded}>
        <div data-copy-block className="min-w-0 w-fit max-w-full pb-1 pl-5 text-muted-foreground">{live ? <div className="whitespace-pre-wrap text-label">{text}</div> : <><MarkdownText text={text} muted /><CopyButton text={text} label="Copy reasoning" placement="reasoning" /></>}</div>
      </Disclosure>
    </div>
  );
}

/** A built-in tool: keep the command readable even with long paths. */
function ToolRow({ part }: { part: Extract<Part, { kind: "tool" }> }) {
  const m = meta(part.tool);
  const failed = part.done && part.detail === "error";
  if (part.tool === "shell" || part.tool === "execute") {
    return <CommandRow command={part.summary || part.tool} running={!part.done}
      status={failed && <span className="text-destructive">failed</span>} />;
  }
  return (
    <div data-copy-block className="animate-fade-in flex min-h-7 w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 py-1 text-left text-label text-muted-foreground">
      {!part.done ? <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin text-accent" />
        : failed ? <AlertCircle aria-hidden className="size-3.5 shrink-0 text-destructive" />
        : <ToolGlyph tool={part.tool} />}
      <span className={cn("shrink-0", failed && "text-destructive")}>{part.done ? m.label : `${m.active}…`}</span>
      {failed && <span className="shrink-0 text-micro text-destructive">failed</span>}
      {part.summary && <span className="min-w-0 flex-[1_1_12rem] whitespace-pre-wrap font-mono text-caption text-faint [overflow-wrap:anywhere]">{part.summary}</span>}
      {part.summary && <CopyButton text={part.summary} label="Copy tool details" />}
    </div>
  );
}
