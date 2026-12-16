"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";
import { Mic, MicOff, Video, VideoOff, PanelRight, ChevronUp, Hand } from "lucide-react";
import { animate } from "motion/react";
import { EXIT, GENTLE, useMotionTokens } from "@/lib/motion";
import { useLiveStore, type LivePhase, type DeviceOpt } from "@/lib/live/liveStore";
import { Caption, UserCaption } from "./LiveCaptions";
import { agreeToDownload, declineDownload, downloadAsk, onDownloadAsk } from "@/lib/live/models";

import { useUi } from "@/lib/uiStore";
import { featureUsed } from "@/lib/featureUse";
import { useChat } from "@/lib/chatStore";
import { activeStep } from "@/lib/live/chatActivity";
import { SweepLabel } from "./ActivityControls";
import { Orb } from "./Orb";
import { CameraPiP } from "./CameraPiP";
import { ScreenTile } from "./ScreenTile";
import { EndCallButton } from "./EndCallButton";
import { HoldToSend } from "./HoldToSend";
import { HintChips } from "./HintChips";
import { TranscriptPanel } from "./TranscriptPanel";
import { TopBar } from "./TopBar";
import { DownloadOffer } from "./DownloadOffer";
import { isTextTarget } from "@/lib/live/keyTargets";
import { SpotlightTour } from "@/components/SpotlightTour";
import { cn } from "@/lib/cn";
import { menuItem, menuLabel, menuPanel, MenuCheck, useMenu, Button, Swap, Tooltip } from "@/components/ui";

export interface InCallProps {
  chatId: string; phase: LivePhase; muted: boolean;
  cameraOn: boolean; screenOn: boolean; cameraStream: MediaStream | null; screenStream: MediaStream | null;
  toggleMute: () => void;
  toggleCamera: () => void | Promise<void>; toggleScreen: () => void | Promise<void>;
  setMic: (id: string) => void; setCam: (id: string) => void;
  getLevels: () => { mic: number; agent: number };
  getBands: () => { mic: number[]; agent: number[] };
  onEnd: () => void;
  sendNow: () => void;
  sendAside: (id: string) => void;
  notForYou: (id: string) => void;
  pttDown: () => void;
  pttUp: () => void;
}

/** The orb is drawn at this size (px, = its 13.75rem box) and scaled down to fit. */
const ORB_BASE = 220;

export function InCall(props: InCallProps) {
  const { chatId, phase, muted, cameraOn, screenOn, cameraStream, screenStream,
    toggleMute, toggleCamera, toggleScreen, setMic, setCam, getLevels, getBands, onEnd, sendNow, sendAside, notForYou, pttDown, pttUp } = props;
  // Narrow selector: the captions and the status line change many times a turn,
  // so only <Caption> subscribes to them; this re-renders for the dock's state.
  const { ptt, mics, cams, micId, camId } = useLiveStore(useShallow((s) => ({
    ptt: s.talk.mode === "ptt", mics: s.mics, cams: s.cams, micId: s.micId, camId: s.camId,
  })));
  const root = useRef<HTMLDivElement>(null);
  const sharing = cameraOn || screenOn; // orb shrinks into the bar while a visual source is on

  const t = useMotionTokens();

  // Entrance: a gentle rise and settle when the call becomes active (skipped
  // under Reduce Motion, which leaves everything at its final state).
  useLayoutEffect(() => {
    const el = root.current;
    if (t.reduce || !el?.children.length) return;
    // The contents rise, never the page: a see-through page showed the home screen
    // under the call. A settled spring leaves `transform: none`, and a leftover
    // transform would re-anchor fixed menus inside them.
    const run = animate([...el.children], { opacity: [0, 1], y: [8, 0], scale: [0.985, 1] }, GENTLE);
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the entrance plays on mount only
  }, []);

  // Exit: a quick settle-down before teardown so ending never feels like a cut.
  const handleEnd = async () => {
    const el = root.current;
    // Under glass the home comes back first, so this fade-out shows it.
    el?.removeAttribute("data-covering");
    if (el && !t.reduce) await animate(el, { opacity: 0, y: 6, scale: 0.99 }, EXIT);
    onEnd();
  };

  // Every call starts on the stage. Activity takes the entire area below the bar.
  const [panelOpen, setPanelOpen] = useState(false);

  // The orb takes the room its box has, up to that box's own design size (rem),
  // so a short or zoomed window shrinks it instead of letting it collide with the
  // lines under it. Measured before paint, so it never shows at a stale size.
  const orbBox = useRef<HTMLDivElement>(null);
  const [orbSize, setOrbSize] = useState(0);
  useLayoutEffect(() => {
    const el = orbBox.current;
    if (!el) return;
    setOrbSize(Math.min(el.clientWidth, el.clientHeight));
    const ro = new ResizeObserver(([e]) => setOrbSize(Math.floor(Math.min(e!.contentRect.width, e!.contentRect.height))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [sharing]);

  // In-call keyboard shortcuts (Enter already belongs to hold-commit).
  // Skipped while Settings, a prompt or any modal is up, when typing or choosing
  // in a field, and when a modifier is involved, except ⌘E (end).
  const toggleHistory = useUi((s) => s.toggleHistory);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const { permission, elicitation } = useLiveStore.getState();
      if (useUi.getState().settingsOpen || permission || elicitation || document.querySelector('[aria-modal="true"]') || isTextTarget(t)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") { e.preventDefault(); featureUsed("n_call_shortcut"); handleEnd(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      switch (e.key) {
        case "m": case "M": toggleMute(); break;
        case "c": case "C": void toggleCamera(); break;
        case "s": case "S": void toggleScreen(); break;
        case "t": case "T": setPanelOpen((v) => !v); break;
        case "h": case "H": toggleHistory(); break;
        default: return;
      }
      featureUsed("n_call_shortcut");
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toggleMute, toggleCamera, toggleScreen, toggleHistory]);

  return (
    <div ref={root} data-covering="stage" className="fixed inset-0 z-stage flex flex-col bg-background">
      <TopBar />

      <div className="relative flex min-h-0 flex-1">
        {/* stage — orb hero, floating tiles, control bar */}
        {/* The stage is a size container, so its secondary lines can give way to the
            orb by the stage's own height (not the window's) at any zoom. */}
        <main inert={panelOpen} className="relative isolate flex min-w-0 flex-1 flex-col items-center overflow-hidden [container:stage/size]">
          {/* Only the orb box shrinks; once it is gone the rest scrolls here, so it never reaches the dock. */}
          {!sharing && (
            <div className="openlive-scroll flex min-h-0 w-full flex-1 flex-col items-center justify-center-safe overflow-y-auto pt-[clamp(0px,calc(30cqh-110px),120px)]">
              <div ref={orbBox} className="relative flex h-[13.75rem] w-[13.75rem] max-w-full shrink-0 grow-0 basis-[13.75rem] items-center justify-center">
                {orbSize > 0 && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="relative" style={{ scale: Math.min(1, orbSize / ORB_BASE), transition: t.reduce ? undefined : "scale 520ms cubic-bezier(0.22,0.68,0.32,1)" }}>
                      <StageOrb chatId={chatId} phase={phase} getLevels={getLevels} getBands={getBands} size={ORB_BASE} />
                    </div>
                  </div>
                )}
              </div>
              <Caption />
              <div className="mt-1 min-h-[1.875rem] shrink-0"><HoldToSend sendNow={sendNow} /></div>
            </div>
          )}

          {cameraOn && <CameraPiP stream={cameraStream} />}
          {screenOn && !cameraOn && <ScreenTile stream={screenStream} />}

          <div className="absolute inset-x-0 top-3 z-20 mx-auto flex w-fit max-w-[min(28rem,calc(100%-7rem))] flex-col gap-2">
            <CallDownloadAsk />
          </div>

          {/* Stacked in flow above the bottom edge, so whatever is shown (the sharing
              pill, hints) takes its own height and nothing can lie over the dock. */}
          <div className="mt-auto flex w-full shrink-0 flex-col items-center gap-3 px-4 pb-4 pt-2">
          {!sharing && <StageActivity chatId={chatId} thinking={phase === "thinking"} />}
          {!sharing && <UserCaption />}
          {/* Status pill (orb + caption) while sharing, above the control bar
              so toggling a screen/camera share never resizes the bar itself. */}
          {sharing && (
            <div className="flex w-full max-w-xl shrink-0 flex-col items-center gap-2">
              <Caption compact />
              <UserCaption compact />
              <HoldToSend sendNow={sendNow} compact />
            </div>
          )}

          {/* contextual hints — above the control bar, quiet, at most two chips */}
          <HintChips className="w-full empty:hidden" />

          {/* The dock: one capsule of equal controls, glass under the glass look and
              solid in flat. A stable width regardless of sharing. */}
          <div data-tour="controls" role="toolbar" aria-label="Call controls"
            className="flex max-w-full items-center gap-1.5 rounded-full border border-hairline p-1.5 shadow-pop surface-float">
            {ptt && <HoldToTalk down={pttDown} up={pttUp} />}
            <ControlWithMenu on={!muted} icon={muted ? MicOff : Mic} danger={muted} label={muted ? "Unmute" : "Mute"} keys="M" onClick={toggleMute}
              devices={mics} activeId={micId} onPick={setMic} kind="Microphone" />
            <ControlWithMenu on={cameraOn} icon={cameraOn ? Video : VideoOff} label={cameraOn ? "Turn camera off" : "Turn camera on"} keys="C" onClick={() => void toggleCamera()}
              devices={cams} activeId={camId} onPick={setCam} kind="Camera" />
            <IconBtn on={panelOpen} label="Open chat" keys="T" onClick={() => setPanelOpen(true)} icon={PanelRight} />
            <span aria-hidden className="mx-1 h-6 w-px bg-border-heavy" />
            <EndCallButton onEnd={handleEnd} />
          </div>
          </div>
        </main>

        {/* full conversation overlay */}
        <TranscriptPanel open={panelOpen} chatId={chatId} onClose={() => setPanelOpen(false)} onSendAside={sendAside} onNotForYou={notForYou} />
      </div>

      <SpotlightTour id="call" steps={[
        { target: "controls", title: "Your call controls", body: "Mute, camera, chat, and hang up. In push to talk, hold your push-to-talk key or the hand on the left while you speak. Press ? anytime for all shortcuts." },
      ]} />
    </div>
  );
}

/** A download the call needs after a mid-call engine or language switch, or for
 *  Whisper standing in for a native engine. The call keeps what it has until yes. */
function CallDownloadAsk() {
  const ask = useSyncExternalStore(onDownloadAsk, downloadAsk, () => null);
  if (!ask) return null;
  return (
    <DownloadOffer title={`Download ${ask.name}?`} meanwhile={ask.meanwhile} files={ask.files} state={ask.state}
      yes="Download" onYes={() => void agreeToDownload()} onNo={declineDownload} className="shadow-pop" />
  );
}

/** Push to talk on screen: held with the pointer, or with Space while it has
 *  focus. The only way to talk in push to talk where no key listener runs: the
 *  web build, or Linux without the input group. */
function HoldToTalk({ down, up }: { down: () => void; up: () => void }) {
  const held = useLiveStore((s) => s.pttActive);
  const key = useLiveStore((s) => s.talk.keys.join(" "));
  // Only a hold this button began is this button's to end: a release of the
  // global key is not.
  const mine = useRef(false);
  const press = () => { if (mine.current) return; mine.current = true; down(); };
  const release = () => { if (!mine.current) return; mine.current = false; up(); };
  return (
    <Tooltip label={key ? `Hold to talk, or hold ${key}` : "Hold to talk"}>
      <Button variant="ghost" icon size="lg" aria-label="Hold to talk" aria-pressed={held}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); press(); }}
        onPointerUp={release} onPointerCancel={release} onBlur={release}
        onKeyDown={(e) => { if (e.key !== " ") return; e.preventDefault(); if (!e.repeat) press(); }}
        onKeyUp={(e) => { if (e.key !== " ") return; e.preventDefault(); release(); }}
        className={cn(held && "bg-foreground/10 text-foreground")}>
        <Hand />
      </Button>
    </Tooltip>
  );
}

function IconBtn({ on, label, keys, onClick, icon: Icon, danger }: { on: boolean; label: string; keys?: string; onClick: () => void; icon: typeof Mic; danger?: boolean }) {
  return (
    <Tooltip label={label} keys={keys}>
      <Button variant="ghost" icon size="lg" onClick={onClick} aria-label={label} aria-pressed={on}
        className={cn(danger ? "bg-destructive/10 text-danger enabled:hover:text-danger" : on && "bg-foreground/10 text-foreground")}>
        <Swap id={Icon.displayName ?? String(on)}><Icon /></Swap>
      </Button>
    </Tooltip>
  );
}

function ControlWithMenu({ on, icon, label, keys, onClick, danger, devices, activeId, onPick, kind }: {
  on: boolean; icon: typeof Mic; label: string; keys: string; onClick: () => void; danger?: boolean;
  devices: DeviceOpt[]; activeId?: string; onPick: (id: string) => void; kind: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { open, mounted, requestClose, toggle } = useMenu(ref, menuRef);
  return (
    <div ref={ref} className="relative flex items-center">
      <IconBtn on={on} label={label} keys={keys} onClick={onClick} icon={icon} danger={danger} />
      {devices.length > 0 && (
        // A full 44px target that also takes the dock's gap after it, so the
        // glyph sits as far from this control as from the next.
        <Tooltip label={`${kind} options`} className="-mr-1.5">
          <button type="button" onClick={toggle} aria-label={`${kind} options`} aria-haspopup="menu" aria-expanded={open}
            className="grid size-control-lg place-items-center rounded-full text-muted-foreground transition hover:text-foreground">
            <ChevronUp className={cn("size-3.5 transition-transform duration-spring ease-spring", open && "rotate-180")} />
          </button>
        </Tooltip>
      )}
      {mounted && (
        <div ref={menuRef} role="menu" aria-label={kind} className={cn("absolute bottom-full left-0 z-overlay mb-3 w-60 max-w-[calc(100vw-2rem)] overflow-hidden", menuPanel)}>
          <div aria-hidden className={menuLabel}>{kind}</div>
          {devices.map((d) => (
            <button key={d.id} role="menuitemradio" aria-checked={d.id === activeId} onClick={() => { onPick(d.id); requestClose(); }}
              className={cn(menuItem, "text-label", d.id === activeId ? "text-foreground" : "text-muted-foreground")}>
              <span className="min-w-0 flex-1 truncate">{d.label}</span>
              {d.id === activeId && <MenuCheck />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The step the agent is working on right now (reasoning, a tool), as one larger
 *  sweeping line above the user's own speech bubble. The row keeps its height
 *  when nothing is running, so neither the bubble nor the orb above it ever
 *  shifts or jumps. Falls back to "Thinking" while the agent has not yet
 *  produced any step. */
function StageActivity({ chatId, thinking }: { chatId: string; thinking: boolean }) {
  const msgs = useChat(chatId);
  const last = msgs[msgs.length - 1];
  const step = last && last.role === "assistant" && !last.done ? activeStep(last.parts, true) : null;
  const text = step ? step.label : thinking ? "Thinking" : "";
  const tone = step ? step.tone : "thinking";
  return (
    <div role="status" className="flex h-8 w-full max-w-[min(26rem,84%)] shrink-0 items-center justify-center px-4 text-center text-[1.0625rem] leading-6 text-muted-foreground">
      {text && <SweepLabel key={tone} text={text} active tone={tone} />}
    </div>
  );
}

/** The call orb. While the agent runs a tool it shows the "acting" look instead of
 *  "thinking", so what it is doing is visible without reading the activity line. */
function StageOrb({ chatId, phase, ...rest }: { chatId: string; phase: LivePhase } & Omit<React.ComponentProps<typeof Orb>, "phase">) {
  const msgs = useChat(chatId);
  const last = msgs[msgs.length - 1];
  const step = last && last.role === "assistant" && !last.done ? activeStep(last.parts, true) : null;
  const state = step?.kind === "reasoning" ? "reasoning" : step?.command ? "acting" : phase;
  return <Orb phase={state} {...rest} />;
}
