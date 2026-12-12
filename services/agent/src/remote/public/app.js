// Open Live · Fluffy Edition — the phone remote. Thin client: the PC runs the
// whole voice loop (Parakeet · brain · Fluffy TTS). This page is the ears
// (microphone), the mouth (speaker) and the eyes (camera), with the big speech
// bubbles. One file, no build step.

const $ = (id) => document.getElementById(id);
const chip = $("chip");
const bubbles = $("bubbles");
const tokenInput = $("token");
const connectBtn = $("connect");
const hearBtn = $("hear");
const pttBtn = $("ptt");
const stopBtn = $("stop");
const camTile = $("camTile");
const camVideo = $("cam");
const camToggle = $("camToggle");
const camFlip = $("camFlip");
const camLook = $("camLook");
const toastEl = $("toast");

const TAG_AUDIO = 0x01;
const TAG_FRAME = 0x02;

let ws = null;
let connected = false;
let audioCtx = null;
let micNode = null;
let spkNode = null;
let micStream = null;
let camStream = null;
let camTimer = null;
let facing = "user";
let listening = false;
let ptt = false;
let srcRate = 24000;
let assistantBubble = null;
let assistantText = "";
let toastTimer = null;

// ── worklets (inline, via Blob URL — no extra files, no CORS) ───────────────

const MIC_WORKLET = `
class RemoteMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.rate = 16000;
    this.pos = 0;
    this.out = [];
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    const step = sampleRate / this.rate;
    let pos = this.pos;
    while (pos < input.length - 1) {
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      this.out.push(input[i0] * (1 - frac) + input[i0 + 1] * frac);
      pos += step;
    }
    this.pos = pos - input.length;
    if (this.out.length >= 1600) {
      const chunk = new Float32Array(this.out.splice(0, this.out.length));
      this.port.postMessage({ cmd: "audio", buf: chunk.buffer }, [chunk.buffer]);
    }
    return true;
  }
}
registerProcessor("remote-mic", RemoteMic);
`;

const SPEAKER_WORKLET = `
class RemoteSpeaker extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.cur = null;
    this.pos = 0;
    this.srcRate = 24000;
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.cmd === "queue") {
        this.queue.push(new Float32Array(d.buf));
        if (d.srcRate) this.srcRate = d.srcRate;
      } else if (d.cmd === "flush") {
        this.queue = [];
        this.cur = null;
        this.pos = 0;
      }
    };
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    const step = this.srcRate / sampleRate;
    let w = 0;
    while (w < out.length) {
      if (!this.cur || this.pos >= this.cur.length - 1) {
        this.cur = this.queue.shift() || null;
        this.pos = 0;
        if (!this.cur) {
          for (; w < out.length; w++) out[w] = 0;
          return [true];
        }
      }
      const i0 = Math.floor(this.pos);
      const frac = this.pos - i0;
      out[w++] = this.cur[i0] * (1 - frac) + this.cur[i0 + 1] * frac;
      this.pos += step;
    }
    return [true];
  }
}
registerProcessor("remote-speaker", RemoteSpeaker);
`;

function blobUrl(code) {
  return URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
}

async function ensureAudio() {
  if (audioCtx) return;
  audioCtx = new AudioContext();
  await audioCtx.audioWorklet.addModule(blobUrl(MIC_WORKLET));
  await audioCtx.audioWorklet.addModule(blobUrl(SPEAKER_WORKLET));
  spkNode = new AudioWorkletNode(audioCtx, "remote-speaker");
  spkNode.connect(audioCtx.destination);
  const mute = audioCtx.createGain();
  mute.gain.value = 0;
  micNode = new AudioWorkletNode(audioCtx, "remote-mic");
  micNode.connect(mute);
  mute.connect(audioCtx.destination);
  micNode.port.onmessage = (e) => {
    if (!connected || !ws || ws.readyState !== 1) return;
    if (!listening && !ptt) return;
    const f32 = new Float32Array(e.data.buf);
    const frame = new Uint8Array(1 + f32.byteLength);
    frame[0] = TAG_AUDIO;
    frame.set(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength), 1);
    ws.send(frame);
  };
}

async function startMic() {
  await ensureAudio();
  if (audioCtx.state === "suspended") await audioCtx.resume();
  if (!micStream) {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const src = audioCtx.createMediaStreamSource(micStream);
    src.connect(micNode);
  }
}

// ── connection ───────────────────────────────────────────────────────────────

const params = new URLSearchParams(location.search);
if (params.get("token")) {
  tokenInput.value = params.get("token");
  localStorage.setItem("olRemoteToken", params.get("token"));
} else {
  tokenInput.value = localStorage.getItem("olRemoteToken") ?? "";
}
connectBtn.onclick = () => (connected ? disconnect() : connect());

function connect() {
  const token = tokenInput.value.trim();
  localStorage.setItem("olRemoteToken", token);
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}/remote?token=${encodeURIComponent(token)}`);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => {
    connected = true;
    connectBtn.textContent = "Trennen";
    setChip("bereit");
    ws.send(JSON.stringify({ type: "hello", lang: "de" }));
    ws.send(JSON.stringify({ type: "mic", on: listening }));
  };
  ws.onclose = () => {
    connected = false;
    connectBtn.textContent = "Verbinden";
    setChip("getrennt");
    assistantBubble = null;
  };
  ws.onerror = () => setChip("Fehler");
  ws.onmessage = (ev) => {
    if (typeof ev.data === "string") onEvent(JSON.parse(ev.data));
    else onBinary(new Uint8Array(ev.data));
  };
}

function disconnect() {
  if (ws) ws.close();
}

function send(obj) {
  if (connected && ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

// ── events ───────────────────────────────────────────────────────────────────

function onEvent(ev) {
  switch (ev.type) {
    case "ready": {
      const stt = ev.stt?.installed ? "Parakeet bereit" : "Parakeet FEHLT";
      const fluffy = ev.tts?.selected?.engine_id ? `Fluffy (${ev.tts.selected.engine_id})` : "Fluffy";
      const brain = ev.brain?.model ? `${ev.brain.provider} · ${ev.brain.model}` : "kein Gehirn";
      toast(`${stt} · ${ev.tts?.configured ? fluffy : "Fluffy FEHLT"} · ${brain}`);
      if (ev.hint) toast(ev.hint);
      setChip("bereit");
      break;
    }
    case "status":
      setChip(ev.state);
      break;
    case "user_text":
      addUserBubble(ev.text);
      assistantBubble = null;
      break;
    case "assistant_delta":
      if (!assistantBubble) {
        assistantBubble = addBubble("assistant", "");
        assistantText = "";
      }
      assistantText += ev.text;
      assistantBubble.querySelector(".txt").textContent = assistantText;
      scrollBottom();
      break;
    case "assistant_text": {
      const b = assistantBubble || addBubble("assistant", ev.text);
      b.querySelector(".txt").textContent = ev.text;
      assistantBubble = b;
      scrollBottom();
      break;
    }
    case "audio_start":
      srcRate = ev.sampleRate || 24000;
      break;
    case "flush_audio":
      if (spkNode) spkNode.port.postMessage({ cmd: "flush" });
      break;
    case "error":
      toast(ev.message || "Fehler");
      setChip("error");
      break;
  }
}

function onBinary(bytes) {
  if (bytes[0] !== TAG_AUDIO || !spkNode) return;
  const f32 = new Float32Array(bytes.buffer.slice(bytes.byteOffset + 1, bytes.byteOffset + bytes.byteLength));
  spkNode.port.postMessage({ cmd: "queue", buf: f32.buffer, srcRate }, [f32.buffer]);
}

const CHIP_TEXT = {
  idle: "bereit",
  listening: "ich horche zu",
  thinking: "ich denke nach",
  speaking: "ich spreche",
  error: "Fehler",
};

function setChip(state) {
  chip.textContent = CHIP_TEXT[state] ?? state;
  chip.className = `chip ${CHIP_TEXT[state] ? state : ""}`;
}

function addBubble(kind, text) {
  const div = document.createElement("div");
  div.className = `bubble ${kind}`;
  const span = document.createElement("div");
  span.className = "txt";
  span.textContent = text;
  div.appendChild(span);
  bubbles.appendChild(div);
  scrollBottom();
  return div;
}

function addUserBubble(text) { addBubble("user", text); }

function scrollBottom() { bubbles.scrollTop = bubbles.scrollHeight; }

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 6000);
}

// ── controls ─────────────────────────────────────────────────────────────────

hearBtn.onclick = async () => {
  listening = !listening;
  if (listening) {
    try { await startMic(); } catch (e) { toast(`Mikrofon: ${e.message}`); listening = false; return; }
    hearBtn.textContent = "Hören: an";
    hearBtn.classList.add("on");
  } else {
    hearBtn.textContent = "Hören: aus";
    hearBtn.classList.remove("on");
  }
  send({ type: "mic", on: listening });
};

pttBtn.onpointerdown = async (e) => {
  e.preventDefault();
  pttBtn.setPointerCapture(e.pointerId);
  ptt = true;
  pttBtn.classList.add("on");
  try { await startMic(); } catch (err) { toast(`Mikrofon: ${err.message}`); }
  send({ type: "ptt", active: true });
};
const pttEnd = () => {
  if (!ptt) return;
  ptt = false;
  pttBtn.classList.remove("on");
  send({ type: "ptt", active: false });
};
pttBtn.onpointerup = pttEnd;
pttBtn.onpointercancel = pttEnd;

stopBtn.onclick = () => {
  send({ type: "stop" });
  if (spkNode) spkNode.port.postMessage({ cmd: "flush" });
  assistantBubble = null;
};

// ── camera (front / back) ────────────────────────────────────────────────────

camToggle.onclick = async () => {
  if (camStream) stopCam();
  else await startCam();
};

async function startCam() {
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 } } });
  } catch (e) { toast(`Kamera: ${e.message}`); return; }
  camVideo.srcObject = camStream;
  camVideo.muted = true;
  camVideo.playsInline = true;
  camVideo.classList.toggle("mirror", facing === "user");
  camTile.hidden = false;
  camToggle.textContent = "Kamera: aus";
  captureFrame();
  camTimer = setInterval(captureFrame, 5000);
}

function stopCam() {
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
  camStream = null;
  clearInterval(camTimer);
  camTimer = null;
  camTile.hidden = true;
  camToggle.textContent = "Kamera: an";
}

camFlip.onclick = async () => {
  facing = facing === "user" ? "environment" : "user";
  if (camStream) {
    stopCam();
    await startCam();
  } else {
    camVideo.classList.toggle("mirror", facing === "user");
  }
  toast(facing === "user" ? "Frontkamera" : "Rückkamera");
};

camLook.onclick = () => {
  if (!camStream) { toast("Kamera ist aus"); return; }
  captureFrame();
  toast("Frame gesendet");
};

function captureFrame() {
  if (!camStream || !connected || !ws || ws.readyState !== 1) return;
  const w = camVideo.videoWidth;
  const h = camVideo.videoHeight;
  if (!w || !h) return;
  const scale = Math.min(1, 1280 / w);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d").drawImage(camVideo, 0, 0, canvas.width, canvas.height);
  canvas.toBlob((blob) => {
    if (!blob) return;
    blob.arrayBuffer().then((buf) => {
      const payload = new Uint8Array(buf);
      const frame = new Uint8Array(1 + payload.byteLength);
      frame[0] = TAG_FRAME;
      frame.set(payload, 1);
      ws.send(frame);
    });
  }, "image/jpeg", 0.7);
}

// ── start ────────────────────────────────────────────────────────────────────

if (tokenInput.value) connect();