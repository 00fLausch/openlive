// The remote session: the phone is the ears, the mouth and the eyes; the PC
// runs the whole loop. Mic PCM (Float32, 16 kHz mono) streams in over the
// /remote WebSocket; EnergyVad finds the utterance; Parakeet transcribes it
// (the Hermes copy, referenced in place); the configured brain answers
// (resolveLive + streamProvider — whatever the user picked in Settings); and
// Fluffy TTS speaks the reply sentence by sentence back as Float32 PCM,
// following the Fluffy server's own global engine/voice selection. Camera JPEG
// frames ride the turn like /live does.

import type { WebSocket } from "ws";
import { streamProvider, type ImagePart, type Message } from "@openlive/harness";
import { collectTurn, cancelledText } from "../turn.js";
import { resolveLive } from "../providers.js";
import { transcribe } from "../voice/native.js";
import { nativeEngine, engineInstalled } from "../voice/native-models.js";
import { fluffySpeak, fluffyConfigured, fluffyStatus, FLUFFY_SAMPLE_RATE, pcm16ToFloat32, type FluffyJob } from "../voice/fluffy.js";
import { pcmBytes, pcmFromBytes } from "../voice/pcm.js";
import { EnergyVad } from "./vad.js";
import { SentenceSplitter } from "./sentence.js";
import { log } from "../log.js";

export const REMOTE_STT_ENGINE = "parakeet-0.6b-v3-int8";
export const REMOTE_TTS_ENGINE = "fluffy";

/** First byte of a binary frame, both directions. */
export const REMOTE_TAG = { AUDIO_IN: 0x01, FRAME_IN: 0x02, AUDIO_OUT: 0x01 } as const;

const MAX_FRAME_BYTES = 3 * 1024 * 1024;
const FRAME_FRESH_MS = 120_000;
const HISTORY_CAP = 40;
/** Room for a reasoning model's thinking plus a short spoken answer. */
const MAX_TOKENS = 2000;

const LANG_NAMES: Record<string, string> = {
  de: "German", en: "English", es: "Spanish", fr: "French", it: "Italian", pt: "Portuguese",
  hi: "Hindi", zh: "Mandarin Chinese", ja: "Japanese", ko: "Korean", uk: "Ukrainian", ru: "Russian",
};

type State = "idle" | "listening" | "thinking" | "speaking" | "error";

interface Frame { data: string; mime: string; at: number }

export class RemoteSession {
  private state: State = "idle";
  private lang = process.env.OPENLIVE_REMOTE_LANG?.trim() || "de";
  private micOn = false;
  private ptt = false;
  private closed = false;
  private readonly vad = new EnergyVad();
  private readonly splitter = new SentenceSplitter();
  private readonly messages: Message[] = [];
  private turn: AbortController | null = null;
  private turnText = "";
  private turnDone = false;
  private frame: Frame | null = null;
  private ttsQueue: string[] = [];
  private ttsStarted = false;
  private ttsWarned = false;
  private pumping = false;
  private pumpPromise: Promise<void> | null = null;

  constructor(private readonly ws: WebSocket) {
    this.messages.push({ role: "system", text: this.systemPrompt() });
  }

  start() {
    this.ws.on("message", (data, isBinary) => {
      try {
        if (isBinary) this.onBinary(data as Buffer);
        else this.onControl(JSON.parse(String(data)) as Record<string, unknown>);
      } catch (e) {
        log.error("remote", "message:", e);
      }
    });
    this.ws.on("close", () => { this.closed = true; this.turn?.abort(); this.vad.reset(); });
    this.ws.on("error", (e) => log.error("remote", "ws:", e));
    void this.sendReady();
  }

  // ── outbound ───────────────────────────────────────────────────────────────

  private send(obj: Record<string, unknown>) {
    if (this.closed || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify(obj));
  }

  private sendBinary(tag: number, bytes: Uint8Array) {
    if (this.closed || this.ws.readyState !== 1) return;
    this.ws.send(Buffer.concat([Buffer.from([tag]), Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)]));
  }

  private setStatus(state: State) {
    this.state = state;
    this.send({ type: "status", state });
  }

  private async sendReady() {
    const stt = nativeEngine(REMOTE_STT_ENGINE);
    const server = await fluffyStatus().catch(() => null);
    let brain: { provider?: string; model?: string; ready?: boolean } = {};
    try {
      const r = resolveLive();
      brain = { provider: r.provider.id, model: r.model, ready: !!r.model && (!!r.provider.keyless || !!r.apiKey) };
    } catch { /* nothing configured yet */ }
    this.send({
      type: "ready",
      lang: this.lang,
      stt: stt ? { id: stt.id, name: stt.name, installed: engineInstalled(stt) } : { id: REMOTE_STT_ENGINE, name: REMOTE_STT_ENGINE, installed: false },
      tts: { id: REMOTE_TTS_ENGINE, configured: fluffyConfigured(), selected: server?.selected ?? null, reachable: server?.reachable ?? false },
      brain,
      hint: !brain.ready ? "Gehirn nicht konfiguriert — Anbieter und Modell in den OpenLive-Einstellungen wählen (oder scripts/seed-brain)." : undefined,
    });
  }

  // ── inbound ────────────────────────────────────────────────────────────────

  private onControl(msg: Record<string, unknown>) {
    switch (msg.type) {
      case "hello":
        if (typeof msg.lang === "string" && LANG_NAMES[msg.lang]) this.setLang(msg.lang);
        void this.sendReady();
        break;
      case "mic":
        this.micOn = msg.on === true;
        if (!this.micOn) {
          this.vad.reset();
          this.ptt = false;
          if (this.state === "listening") this.setStatus("idle");
        } else if (this.state === "idle") this.setStatus("listening");
        break;
      case "ptt":
        this.ptt = msg.active === true;
        if (!this.ptt) {
          this.vadEvents(this.vad.forceEnd());
          if (!this.micOn && this.state === "listening") this.setStatus("idle");
        } else if (this.state === "idle") this.setStatus("listening");
        break;
      case "stop":
        this.stopEverything();
        break;
      case "lang":
        if (typeof msg.lang === "string" && LANG_NAMES[msg.lang]) {
          this.setLang(msg.lang);
          this.send({ type: "lang", lang: this.lang });
        }
        break;
    }
  }

  private setLang(lang: string) {
    this.lang = lang;
    this.messages[0] = { role: "system", text: this.systemPrompt() };
    this.splitter.reset();
  }

  private onBinary(data: Buffer) {
    const tag = data[0];
    const payload = data.subarray(1);
    if (tag === REMOTE_TAG.AUDIO_IN) {
      if (!this.micOn && !this.ptt) return;
      const samples = pcmFromBytes(payload);
      if (!samples || !samples.length) return;
      this.vadEvents(this.vad.feed(samples));
    } else if (tag === REMOTE_TAG.FRAME_IN) {
      if (payload.byteLength > MAX_FRAME_BYTES) return;
      this.frame = { data: payload.toString("base64"), mime: "image/jpeg", at: Date.now() };
    }
  }

  private vadEvents(events: ReturnType<EnergyVad["feed"]>) {
    for (const ev of events) {
      if (ev.type === "speech_start") {
        // Speaking over the assistant cuts it off, like a real conversation.
        if (this.state === "thinking" || this.state === "speaking") this.bargeIn();
      } else {
        void this.handleUtterance(ev.samples);
      }
    }
  }

  // ── the turn ───────────────────────────────────────────────────────────────

  private async handleUtterance(samples: Float32Array) {
    if (this.closed) return;
    const stt = nativeEngine(REMOTE_STT_ENGINE);
    if (!stt || stt.kind !== "asr" || !engineInstalled(stt)) {
      this.send({ type: "error", message: `Spracherkennung fehlt: ${REMOTE_STT_ENGINE} ist nicht verfügbar.` });
      this.backToListening();
      return;
    }
    this.setStatus("thinking");
    const ctrl = new AbortController();
    this.turn = ctrl;
    this.turnText = "";
    this.turnDone = false;
    try {
      const heard = await transcribe(stt, samples, ctrl.signal, this.lang);
      const text = (heard.text ?? "").trim();
      if (!text) { this.backToListening(ctrl); return; }
      this.send({ type: "user_text", text, final: true });
      const images: ImagePart[] | undefined =
        this.frame && Date.now() - this.frame.at < FRAME_FRESH_MS ? [{ data: this.frame.data, mime: this.frame.mime }] : undefined;
      this.remember({ role: "user", text, ...(images ? { images } : {}) });
      await this.runTurn(ctrl);
    } catch (e) {
      if (!ctrl.signal.aborted && !this.closed) {
        log.error("remote", "turn:", e);
        this.send({ type: "error", message: String((e as Error)?.message ?? e) });
      }
      this.backToListening(ctrl);
    }
  }

  private async runTurn(ctrl: AbortController) {
    const resolved = resolveLive();
    if (!resolved.model || !(resolved.provider.keyless || resolved.apiKey)) {
      this.send({ type: "error", message: "Gehirn nicht konfiguriert — Anbieter und Modell in den OpenLive-Einstellungen wählen." });
      this.setStatus("error");
      return;
    }
    const gen = streamProvider(resolved.provider, resolved.apiKey ?? undefined, {
      model: resolved.model,
      messages: this.messages,
      tools: [],
      maxTokens: MAX_TOKENS,
      ...(resolved.effort === "off" && { thinkingOff: true }),
    }, ctrl.signal);
    const turn = await collectTurn(gen, (ev) => {
      if (ev.type !== "text_delta") return;
      this.turnText += ev.text;
      this.send({ type: "assistant_delta", text: ev.text });
      for (const s of this.splitter.push(ev.text)) this.enqueueTts(s);
    });
    this.turnDone = true;
    if (!ctrl.signal.aborted) {
      const rest = this.splitter.flush();
      if (rest) this.enqueueTts(rest);
      this.remember({ role: "assistant", text: turn.text });
      this.send({ type: "assistant_text", text: turn.text });
    }
    await this.drainTts();
    if (this.turn === ctrl) {
      this.turn = null;
      this.backToListening(ctrl);
    }
  }

  private remember(m: Message) {
    this.messages.push(m);
    if (this.messages.length > HISTORY_CAP + 1) this.messages.splice(1, this.messages.length - HISTORY_CAP - 1);
  }

  private backToListening(ctrl?: AbortController) {
    if (ctrl && this.turn && this.turn !== ctrl) return; // a newer turn owns the state
    this.setStatus(this.micOn || this.ptt ? "listening" : "idle");
  }

  // ── stopping and barge-in ──────────────────────────────────────────────────

  private bargeIn() {
    this.abortTurn();
    this.setStatus(this.micOn || this.ptt ? "listening" : "idle");
  }

  private stopEverything() {
    this.abortTurn();
    this.vad.reset();
    this.splitter.reset();
    this.setStatus(this.micOn || this.ptt ? "listening" : "idle");
  }

  private abortTurn() {
    const t = this.turn;
    this.turn = null;
    this.ttsQueue = [];
    if (this.ttsStarted) {
      this.ttsStarted = false;
      this.send({ type: "flush_audio" });
      this.send({ type: "audio_end" });
    }
    if (t && !this.turnDone) {
      // What was heard of the reply stays in the history, marked as stopped.
      const spoken = this.turnText.trim();
      this.messages.push({ role: "assistant", text: cancelledText(spoken).trimStart() });
    }
    t?.abort();
    this.splitter.reset();
    this.turnText = "";
    this.turnDone = false;
  }

  // ── speech out (Fluffy TTS, serial, sentence by sentence) ──────────────────

  private enqueueTts(sentence: string) {
    const s = sentence.trim();
    if (!s) return;
    if (!fluffyConfigured()) {
      if (!this.ttsWarned) {
        this.ttsWarned = true;
        this.send({ type: "error", message: "Fluffy TTS nicht konfiguriert — OPENLIVE_FLUFFY_KEY in der .env des Agenten setzen." });
      }
      return;
    }
    this.ttsQueue.push(s);
    void this.pumpTts();
  }

  private pumpTts(): Promise<void> {
    if (this.pumping) return this.pumpPromise!;
    this.pumping = true;
    this.pumpPromise = this.drainQueue().finally(() => { this.pumping = false; this.pumpPromise = null; });
    return this.pumpPromise;
  }

  private async drainQueue() {
    while (this.ttsQueue.length && !(this.turn?.signal.aborted ?? false)) {
      await this.speakSentence(this.ttsQueue.shift()!);
    }
    if (!this.ttsQueue.length && this.ttsStarted) {
      this.ttsStarted = false;
      this.send({ type: "audio_end" });
      if (this.turn && !this.turnDone) this.setStatus("thinking");
    }
  }

  private speakSentence(sentence: string): Promise<void> {
    return new Promise((resolve) => {
      if (!this.ttsStarted) {
        this.ttsStarted = true;
        this.setStatus("speaking");
        this.send({ type: "audio_start", sampleRate: FLUFFY_SAMPLE_RATE });
      }
      const signal = this.turn?.signal;
      const job: FluffyJob = fluffySpeak(sentence, {
        lang: this.lang,
        ...(signal ? { signal } : {}),
        onChunk: (pcm16) => this.sendBinary(REMOTE_TAG.AUDIO_OUT, pcmBytes(pcm16ToFloat32(pcm16))),
      });
      job.started.catch(() => { /* a failure surfaces through done */ });
      job.done.then(() => resolve(), () => resolve());
    });
  }

  private async drainTts() {
    while (this.pumpPromise) await this.pumpPromise;
  }

  private systemPrompt(): string {
    const base = process.env.OPENLIVE_REMOTE_SYSTEM_PROMPT?.trim()
      || "You are a voice assistant in a spoken conversation. Answer briefly and naturally — one to three sentences unless the person asks for more. Your reply is spoken aloud: no markdown, no lists, no emoji, no stage directions.";
    const name = LANG_NAMES[this.lang];
    return name && this.lang !== "en" ? `${base}\nAlways reply in ${name}.` : base;
  }
}