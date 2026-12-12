#!/usr/bin/env node
// Cross-platform `next dev` launcher. The old script used POSIX-only inline env +
// ${VAR:-default} expansion, which breaks on Windows cmd/powershell.
// Next starts as this interpreter with the resolved script path, not as a PATH
// shim: under pnpm `next` is on PATH, but a plain node launch (the tracker card
// does exactly that) has no node_modules/.bin in PATH and the spawn failed.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const agentPort = process.env.AGENT_PORT ?? "8787";
const webPort = process.env.WEB_PORT ?? "3000";
// A preset NEXT_PUBLIC_LIVE_WS_URL wins: the phone reaches the agent through
// Tailscale Serve, where "localhost" would be the phone itself. Desktop and the
// default dev path keep ws://localhost.
const nextBin = join(dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "dev", "-p", webPort], {
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_LIVE_WS_URL: process.env.NEXT_PUBLIC_LIVE_WS_URL || `ws://localhost:${agentPort}` },
});
// Forward termination so `next` (and its next-server child) die WITH us instead of
// lingering when concurrently tears the dev stack down — otherwise next-server keeps
// holding the web port and the next start fails.
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, () => { try { child.kill(sig); } catch { /* */ } });
child.on("exit", (code) => process.exit(code ?? 0));
