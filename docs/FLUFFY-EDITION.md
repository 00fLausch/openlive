# Open Live · Fluffy Edition

Dies ist ein Fork von `katipally/openlive` (Apache-2.0), umgebaut für den Einsatz auf dem
eigenen PC mit **Handy als Fernbedienung**. Alles läuft lokal: Spracherkennung, Sprachausgabe
und das „Gehirn“ auf dem Rechner; am Handy erscheint die Remote-Seite mit den großen
Sprechblasen, Mikrofon und Lautsprecher laufen live, die Kamera (vorne/hinten) schickt
Bilder an das Gehirn.

## Was diese Edition anders macht

| Bereich | Änderung |
| --- | --- |
| Spracherkennung | **Parakeet TDT 0.6B v3 INT8** wird nicht heruntergeladen, sondern auf den vorhandenen Hermes-Ordner verwiesen (`%LOCALAPPDATA%\hermes\models\parakeet-v3-int8`). Download und Löschen dieser Engine sind gesperrt (`services/agent/src/voice/native-models.ts`, `routes.ts`). |
| Sprachausgabe | Neue Engine-Familie **`fluffy`**: HTTP-Client auf den Fluffy-TTS-Server (`services/agent/src/voice/fluffy.ts`), engine-neutral — es gilt die dort getroffene Auswahl (z. B. OmniVoice), kein Modelloverride pro Aufruf. Standard für Deutsch. |
| Handy-Remote | Neuer WS-Kanal `/remote` im Agent-Service (`services/agent/src/remote/`): Mikrofon-PCM rein, Antwort-Ton + Events raus. Die Remote-Seite selbst serviert der Agent unter `http://127.0.0.1:8787/remote` (`services/agent/src/remote/public/`) — mobil, dunkel, große Sprechblasen, Hold-to-Talk, Kamera-Kachel mit Umschalter. |
| Voice-Loop | Server-seitig statt im Browser: Energie-VAD (`remote/vad.ts`, Hangover ~550 ms, 60-s-Cap), Satz-Trennung (`remote/sentence.ts`), Parakeet-Transkript, bestehender Turn-Runner als Gehirn, Satzweise Fluffy-TTS, Barge-in bricht laufende Antworten ab. |
| Denken aus | Settings > Models > Thinking > Off, auch in der Leiste im Gespräch. Gilt für lokale Modelle und API-Modelle; Modelle, die das Denken nicht abschalten können, laufen auf ihrer niedrigsten Stufe (`packages/harness/src/thinking-off.ts`). |
| Gehirn | Wird per `services/agent/scripts/seed-brain.ts` gesetzt (OpenAI-kompatibler Anbieter, z. B. lokales Strata über den `ollama`-Provider-Trick). |

## Starten

Auf diesem PC bleibt der Agent in der `pnpm dev`-concurrently-Kette beim Start hängen
(Web kommt hoch, Agent nicht). Bewährt sind die Prozesse einzeln — dafür liegt
**`start-fluffy.bat`** im Repo-Root (zwei Fenster: Agent `:8787`, Web `:3000`).
Manuell geht ebenso:

```
pnpm --filter @openlive/agent dev   # Agent, 127.0.0.1:8787
pnpm --filter @openlive/web dev     # Web,  :3000
```

Ports, die hier besetzt sind und nicht verwendet werden: 8765 (öffentlicher Funnel),
8791 (Local Voice), 7870 (Fluffy TTS), 8888 (Unsloth).

## Konfiguration (`.env` im Repo-Root, nie committen)

| Variable | Bedeutung |
| --- | --- |
| `OPENLIVE_FLUFFY_URL` | Basis-URL des Fluffy-TTS-Servers (Default `http://127.0.0.1:7870`). |
| `OPENLIVE_FLUFFY_KEY` | Bearer-Key (`fts_…`) für den Fluffy-TTS-Server. |
| `OPENLIVE_REMOTE_TOKEN` | Token für den Handy-Kanal (`?token=` am WS und an der Seite). Ohne Wert: nur Loopback. |
| `OPENLIVE_REMOTE_LANG` | Antworotsprache (Default `de`). |
| `OPENLIVE_ENGINE_DIR_PARAKEET_0_6B_V3_INT8` | Override für das Parakeet-Verzeichnis (sonst Hermes-Ordner, sonst Download). |
| `OPENLIVE_REMOTE_SYSTEM_PROMPT` | Optionaler System-Prompt für den Remote-Turn. |

Gehirn setzen (einmalig, oder bei Modellwechsel):

```
pnpm --filter @openlive/agent exec tsx scripts/seed-brain.ts
```

## Zugriff vom Handy

Mikrofon/Kamera brauchen HTTPS (Secure Context) — über Tailscale Serve auf freien Ports
(nicht 8765/8791/7870/8888):

```
tailscale serve --bg --https=8444 http://127.0.0.1:3000   # Web-UI (die App selbst)
tailscale serve --bg --https=8445 http://127.0.0.1:8787   # Agent (WS /live, /remote)
```

Am Handy `https://<rechner>.ts.net:8444/` öffnen: dieselbe Web-App mit dem gleichen
Design wie am Rechner. Der Live-WS geht über `:8445` (`NEXT_PUBLIC_LIVE_WS_URL` in
`apps/web/.env`, gitignored); der Agent-Key bleibt server-seitig im Next-Proxy und landet
nie im Browser. **Kein Token**: die WS-Gates akzeptieren Loopback- und Tailnet-Origin
(`.ts.net`, Tailnet-IP); ein gesetzter `OPENLIVE_REMOTE_TOKEN` bleibt als zusätzliches
Gate möglich, wird aber nirgends abgefragt. Die schlanke `/remote`-Seite (Port 8445)
connectet automatisch ohne Eingabe und bleibt als Fallback.

Kamera: die Web-App nutzt am Handy standardmäßig die Rückkamera; Vorder-/Rückkamera lässt
sich über die Geräteauswahl in den Einstellungen umstellen.

## Prüfen

- `services/agent/scripts/verify-remote.mjs` simuliert ein Handy: erzeugt einen neutralen
  deutschen Testsatz per Fluffy TTS, schickt ihn als PCM in den Remote-Kanal und wartet auf
  Transkript + Antwort + Ton. Ausgabe: `data/remote-live/report.json` + `reply.f32`.
- Unit-Tests: `pnpm vitest run services/agent/src/remote packages/shared/src/telemetry-docs.test.ts
  apps/web/src/lib/live/pipelineConfig.test.ts` — alle grün.
- Hinweis: `pnpm test` zeigt auf diesem Rechner ~30 vorhandene Fehler in
  `acp-agent.test.ts`/`session-cut.test.ts`/`session-mcp.test.ts` (ACP-CLI-Stubs fehlen);
  dieselben Fehler treten auf einem unveränderten Fork-Tree auf — sie kommen nicht aus
  dieser Edition.

## Bekannte Eigenheiten

- `pnpm dev` (concurrently): Agent hängt auf diesem PC beim Start → `start-fluffy.bat`.
- Headless-Screenshots mit `--window-size` spiegeln die Windows-Anzeiseskalierung nicht 1:1;
  für echte Mobilbreiten die Seite in ein 390-px-iframe einbetten.