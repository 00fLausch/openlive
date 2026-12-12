@echo off
rem Open Live Fluffy Edition - startet Web (:3000) und Agent (:8787) nebeneinander.
rem Auf diesem PC bleibt der Agent in der concurrently-Kette von "pnpm dev"
rem haengen; beide Prozesse einzeln gestartet sind bewaehrt (siehe docs).
rem Jedes Fenster bleibt offen: Logs sichtbar, Schliessen beendet den Dienst.
cd /d "%~dp0"
start "OpenLive Agent" cmd /k "pnpm --filter @openlive/agent dev"
start "OpenLive Web" cmd /k "pnpm --filter @openlive/web dev"