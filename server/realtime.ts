/**
 * StudyForge realtime server — WebSockets over a plain Node HTTP server.
 *
 * - Auth: session cookie on the upgrade request (same cookie as the web app).
 * - Rooms: chat, presence, typing, whiteboard ops, focus question.
 * - Persistence: every event is written to Postgres first, then fanned out.
 *
 * Run: npx tsx server/realtime.ts   (or `npm run realtime`)
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { env } from "@/lib/env";
import { closePool, pingDb } from "@/lib/db";
import {
  authenticate,
  handleDisconnect,
  handleMessage,
  type Connection,
  type Transport,
} from "@/lib/../realtime/core";
import { isClientMessage, type ServerMessage } from "@/lib/../realtime/types";

const PORT = env().REALTIME_PORT;

/** connId → socket */
const sockets = new Map<string, WebSocket>();
/** roomId → connIds */
const roomIndex = new Map<string, Set<string>>();

const transport: Transport = {
  send(conn, msg) {
    deliver(conn.id, msg);
  },
  broadcast(room, msg, exceptConnId) {
    const set = roomIndex.get(room);
    if (!set) return;
    for (const connId of set) {
      if (connId === exceptConnId) continue;
      deliver(connId, msg);
    }
  },
  connections() {
    return [...connections.values()];
  },
};

const connections = new Map<string, Connection>();

function deliver(connId: string, msg: ServerMessage) {
  const ws = sockets.get(connId);
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(msg));
  } catch (err) {
    console.error("[realtime] send failed:", (err as Error).message);
  }
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  // Health probe for ops tooling
  if (req.url === "/health") {
    const db = await pingDb();
    const payload = JSON.stringify({
      ok: db.ok,
      db,
      connections: connections.size,
      rooms: roomIndex.size,
      uptimeSeconds: Math.round(process.uptime()),
    });
    res.writeHead(db.ok ? 200 : 503, { "content-type": "application/json" });
    res.end(payload);
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("StudyForge realtime server — connect via WebSocket at /ws");
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 });

server.on("upgrade", async (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== "/ws") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  const token = readCookie(req.headers.cookie, "sf_session");
  const user = await authenticate(token);
  if (!user) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    const connId = randomUUID();
    const conn: Connection = {
      id: connId,
      userId: user.id,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      rooms: new Set(),
      send: (msg) => deliver(connId, msg),
      close: (code, reason) => {
        try {
          ws.close(code ?? 1000, reason);
        } catch {
          /* already closed */
        }
      },
    };

    sockets.set(connId, ws);
    connections.set(connId, conn);

    conn.send({ t: "ready", userId: user.id, displayName: user.displayName });

    ws.on("message", async (data) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString());
      } catch {
        conn.send({ t: "error", code: "bad_json", message: "Invalid message." });
        return;
      }
      if (!isClientMessage(parsed)) {
        conn.send({ t: "error", code: "bad_message", message: "Unknown message type." });
        return;
      }

      // Maintain the reverse index for broadcasts
      if (parsed.t === "subscribe") {
        let set = roomIndex.get(parsed.room);
        if (!set) {
          set = new Set();
          roomIndex.set(parsed.room, set);
        }
        set.add(connId);
      } else if (parsed.t === "unsubscribe") {
        roomIndex.get(parsed.room)?.delete(connId);
        if (roomIndex.get(parsed.room)?.size === 0) roomIndex.delete(parsed.room);
      }

      try {
        await handleMessage(conn, parsed, transport);
      } catch (err) {
        console.error("[realtime] handler error:", err);
        conn.send({ t: "error", code: "server", message: "Something went wrong. Please retry." });
      }
    });

    ws.on("close", () => {
      // Remove from every room index entry
      for (const set of roomIndex.values()) set.delete(connId);
      for (const [room, set] of roomIndex) if (set.size === 0) roomIndex.delete(room);
      sockets.delete(connId);
      connections.delete(connId);
      handleDisconnect(conn, transport);
    });

    ws.on("error", (err) => {
      console.error("[realtime] socket error:", err.message);
    });
  });
});

// Heartbeat: drop dead sockets so presence stays honest
const heartbeat = setInterval(() => {
  for (const [id, ws] of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
    } else if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      sockets.delete(id);
      connections.delete(id);
    }
  }
}, 30_000);
heartbeat.unref?.();

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[realtime] WebSocket server listening on :${PORT} (path /ws)`);
});

async function shutdown(signal: string) {
  console.log(`[realtime] ${signal} received — shutting down`);
  clearInterval(heartbeat);
  for (const ws of sockets.values()) {
    try {
      ws.close(1001, "server shutting down");
    } catch {
      /* ignore */
    }
  }
  server.close();
  await closePool().catch(() => {});
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
