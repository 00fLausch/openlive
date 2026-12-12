// The phone remote page, served by the agent itself: one origin for page and
// WebSocket (Tailscale Serve forwards both), no Next.js build in the path, and
// the page stays a thin client — the PC runs the whole voice loop.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono, type Context } from "hono";

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "public");

const send = (file: string, type: string) => (c: Context) =>
  c.body(readFileSync(join(PUBLIC, file)), { headers: { "content-type": type, "cache-control": "no-store" } });

export const remoteRoutes = new Hono();
remoteRoutes.get("/", send("index.html", "text/html; charset=utf-8"));
remoteRoutes.get("/app.js", send("app.js", "text/javascript; charset=utf-8"));
remoteRoutes.get("/style.css", send("style.css", "text/css; charset=utf-8"));