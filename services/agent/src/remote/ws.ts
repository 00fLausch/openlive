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

/** Tailnet pages (the phone via Tailscale Serve) are the user's own devices;
 *  the private tailnet is the gate. Same rule as the /live upgrade. */
const tailnetOrigin = (origin: string | undefined): boolean => {
  if (!origin) return false;
  try {
    const host = new URL(origin).hostname;
    return host.endsWith(".ts.net") || /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host);
  } catch { return false; }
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
  // The phone needs nothing typed: loopback or a tailnet origin (Tailscale
  // Serve) connects; a configured token still works as an extra gate.
  const ok = matches(given, token) || loopbackOrigin(req.headers.origin) || tailnetOrigin(req.headers.origin);
  if (!ok) {
    log.warn("remote", `upgrade rejected — origin ${req.headers.origin} is not this machine or the tailnet`);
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