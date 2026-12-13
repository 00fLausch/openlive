# OpenLive – mobile Überarbeitung
GROSS · CLOUD · 13.12.2026

1. Sitzungen, Chatfläche, Meldungen, Tastatur und Kopfzeile im Hauptlauf. Wechsel isoliert den Verlauf über eine neue Chat-ID. Nur explizite Historienauswahl lädt alte Sitzungen.
2. Getrennte Standard-Aufträge für Sprachunterbrechung und Wartephrasen, Kamera und Animation sowie persönliche Einstellungen. Bestehende Änderungen erhalten.
3. Integration über LiveStore, LiveDock und Einstellungen. Typprüfung, Vitest, mobile Browserprüfung und separater Review. Besondere Risiken sind Echofehler, asynchrone Antworten und iOS-Tastatur.

## Stand
Umgesetzt und gezielt getestet. Die drei getrennten workflow-standard-Aufträge wurden ausgeführt. Integration und Diff-Prüfung im Hauptlauf. Keine Nutzerabnahme.
- pnpm exec vitest run mit voiceEngine, audioPlayback, echoReference, narrator (104), waveOrb (37), personalities, settingsSearch, settings/route, memory/notes (68), liveClient (4). Zusammen 213 erfolgreich.
- pnpm --filter @openlive/web --filter @openlive/agent typecheck erfolgreich. Web nach Integration erneut erfolgreich. git diff --check ohne Befund.
- Playwright mit simulierten Daten und Edge auf 320 und 393 Pixeln. Neun Bedienelemente auf einer Höhe, Chat ab y=48 über volle Breite bis zur Unterkante. Danach auch auf breiten Fenstern dieselbe Vollflächenansicht aktiviert.
- Bei Agentenwechsel eigener Chat mit bisherigem Projektordner und neuem Start über die Lobby. Alte Chats über History. Persönlichkeiten schalten die Verwendung gemeinsamer Notizen einzeln um.
- Offen für Geräteabnahme bleiben echtes iOS, Mikrofon und Lautsprecherecho, Kamera sowie echter Agentenwechsel. Kein Komplettlauf.
