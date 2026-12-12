// The /remote upgrade gate. One http server has one "upgrade" listener
// (live/ws.ts owns it and branches here first), so the phone's WebSocket rides
// the agent's port: Tailscale Serve forwards page and socket from one origin,
// and the token is the gate whenever the port is not loopback-only.

import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { WebSocketServer } from "ws";
import { log } from "../log.js";
import { RemoteSession } from "./pipeline.js";

export const remoteToken = () => process.env.OPENLIVE_REMOTE_TOKEN?.trim() || "";

const loopbackOrigin = (origin: string | undefined): boolean => {
  if (!origin) return true;
  try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname); } catch { return false; }
};

function matches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/** Takes a /remote upgrade when the path matches; true = handled (accepted or rejected). */
export function tryRemoteUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL, wss: WebSocketServer): boolean {
  if (url.pathname !== "/remote") return false;
  const token = remoteToken();
  const given = url.searchParams.get("token") ?? "";
  // With a token set it is the gate (the phone arrives through Tailscale Serve,
  // whose Host is the tailnet name); without one, only a local page may connect.
  const ok = token ? matches(given, token) : loopbackOrigin(req.headers.origin);
  if (!ok) {
    log.warn("remote", `upgrade rejected — ${token ? "bad or missing token" : `origin ${req.headers.origin} is not this machine`}`);
    socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return true;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    log.debug("remote", "phone session connected");
    void new RemoteSession(ws).start();
  });
  return true;
}