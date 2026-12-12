// Simulates the phone against the remote session — no phone, no microphone:
// connects to /remote, speaks a neutral German sentence (Fluffy TTS makes the
// test audio as 16 kHz PCM), and waits for transcript, reply deltas and audio
// chunks. Received audio lands in data/remote-live/ (gitignored). No personal
// data anywhere. Run from services/agent:  node scripts\verify-remote.mjs
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const env = {};
for (const line of readFileSync(resolve(repoRoot, ".env"), "utf8").split("\n")) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const token = env.OPENLIVE_REMOTE_TOKEN;
const fluffyUrl = env.OPENLIVE_FLUFFY_URL || "http://127.0.0.1:7870";
const port = env.AGENT_PORT || "8787";
if (!token) { console.error("OPENLIVE_REMOTE_TOKEN fehlt in der .env."); process.exit(1); }

// 1) Neutral German test sentence, synthesized locally by Fluffy TTS.
const text = "Guten Tag. Dies ist ein Test der Fernbedienung am Handy.";
const r = await fetch(`${fluffyUrl}/api/v1/tts`, {
  method: "POST",
  headers: { Authorization: `Bearer ${env.OPENLIVE_FLUFFY_KEY}`, "content-type": "application/json" },
  body: JSON.stringify({ text, output: { format: "pcm", sample_rate: 16000, channels: 1 }, delivery: { mode: "return" } }),
});
if (!r.ok) { console.error("Fluffy TTS fehlgeschlagen:", r.status, (await r.text()).slice(0, 200)); process.exit(1); }
const pcm16 = new Uint8Array(await r.arrayBuffer());
const n = pcm16.byteLength & ~1;
const speech = new Float32Array(n >> 1);
const i16 = new Int16Array(pcm16.buffer, pcm16.byteOffset, n >> 1);
for (let i = 0; i < i16.length; i++) speech[i] = i16[i] / 32768;
const audioIn = new Float32Array(speech.length + 16000); // 1 s silence ends the utterance
audioIn.set(speech);
console.log(`Testsatz ${(speech.length / 16000).toFixed(2)} s per Fluffy TTS erzeugt.`);

// 2) The simulated phone: hello, mic on, then the audio in 200 ms chunks.
const ws = new WebSocket(`ws://127.0.0.1:${port}/remote?token=${encodeURIComponent(token)}`);
const outDir = resolve(repoRoot, "data", "remote-live");
mkdirSync(outDir, { recursive: true });
const audioParts = [];
const userTexts = [];
const assistantTexts = [];
let currentAssistant = "";
let audioChunks = 0, ready = null, lastStatus = null;
let finish = null;
let secondWindow = false;
const done = new Promise((res) => { finish = res; });

ws.on("open", () => {
  ws.send(JSON.stringify({ type: "hello", lang: "de" }));
  ws.send(JSON.stringify({ type: "mic", on: true }));
  let offset = 0;
  const timer = setInterval(() => {
    if (offset >= audioIn.length) { clearInterval(timer); return; }
    const end = Math.min(offset + 3200, audioIn.length);
    const bytes = new Uint8Array(audioIn.buffer, audioIn.byteOffset + offset * 4, (end - offset) * 4);
    const frame = new Uint8Array(1 + bytes.length);
    frame[0] = 0x01;
    frame.set(bytes, 1);
    ws.send(frame);
    offset = end;
  }, 20);
});
ws.on("message", (data, isBinary) => {
  if (!isBinary) {
    const ev = JSON.parse(String(data));
    if (ev.type === "ready") ready = ev;
    else if (ev.type === "status") {
      lastStatus = ev.state;
      if (ev.state === "error") finish?.("fehler");
    } else if (ev.type === "user_text") userTexts.push(ev.text);
    else if (ev.type === "assistant_delta") currentAssistant += ev.text;
    else if (ev.type === "assistant_text") {
      assistantTexts.push(ev.text);
      currentAssistant = "";
      // A pause between sentences can split the test into two turns (the second
      // barges into the first reply). Give the second one 6 s, then finish.
      if (!secondWindow) { secondWindow = true; setTimeout(() => finish?.("done"), 6000); }
    } else if (ev.type === "error") console.error("Fehler:", ev.message);
    return;
  }
  if (data[0] === 0x01) { audioChunks++; audioParts.push(Buffer.from(data.buffer, data.byteOffset + 1, data.length - 1)); }
});
ws.on("error", (e) => { console.error("WS-Fehler:", e.message); process.exit(1); });

const timeout = setTimeout(() => finish?.("timeout"), 240000);
const how = await done;
clearTimeout(timeout);

const audio = Buffer.concat(audioParts);
writeFileSync(resolve(outDir, "reply.f32"), audio);
writeFileSync(resolve(outDir, "report.json"), JSON.stringify({ how, ready, userTexts, assistantTexts, audioChunks, seconds24k: audio.length / 4 / 24000, lastStatus }, null, 2));
console.log("ready:      ", JSON.stringify(ready));
console.log("Erkennung:  ", userTexts.length ? userTexts.map((t) => `"${t}"`).join(" + ") : "(leer)");
console.log("Antworten:  ", assistantTexts.length ? assistantTexts.map((t) => `"${t.slice(0, 120)}"`).join(" + ") : "(leer)");
console.log(`Audio:      ${audioChunks} Chunks, ${(audio.length / 4 / 24000).toFixed(2)} s @ 24 kHz, Status ${lastStatus}, Ende: ${how}`);
console.log(`Dateien:    ${resolve(outDir, "reply.f32")} + report.json`);
ws.close();
process.exit(0);