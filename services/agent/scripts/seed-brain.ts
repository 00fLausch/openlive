// Seeds the local brain as OpenLive's default — the OpenAI-compatible server
// on this machine (Strata, Unsloth Studio, vLLM, …): provider "ollama" with its
// own base URL and the first model it lists. Run once per machine or after a
// model swap:
//   .\node_modules\.bin\tsx.cmd scripts\seed-brain.ts [http://127.0.0.1:8080]
import { setSetting, getAllSettings } from "@openlive/db";

const base = (process.argv[2] ?? process.env.OPENLIVE_BRAIN_URL ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
try {
  const res = await fetch(`${base}/v1/models`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const list = (await res.json()) as { data?: { id: string }[] };
  const model = list.data?.[0]?.id;
  if (!model) throw new Error("the server lists no models");
  await setSetting("liveProviderId", "ollama");
  await setSetting("liveModel", model);
  await setSetting("ollamaBaseUrl", base);
  console.log(`Gehirn gesetzt: ollama @ ${base}/v1, Modell ${model}`);
  console.log("Settings jetzt:", JSON.stringify(getAllSettings()));
} catch (e) {
  console.error(`Gehirn-Seed fehlgeschlagen bei ${base}:`, String((e as Error)?.message ?? e));
  process.exit(1);
}