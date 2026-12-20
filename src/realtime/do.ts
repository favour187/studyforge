/**
 * Cloudflare Durable Object backing the realtime layer.
 *
 * The Node `ws` server in `server/realtime.ts` cannot run on Workers, so
 * production traffic is served from this DO instead. Message semantics live in
 * `./core.ts` and are shared verbatim with the Node server — only the
 * transport differs.
 *
 * Hibernation: instance fields are discarded whenever the DO sleeps, so
 * nothing durable may live there. Every socket carries its own state in
 * `serializeAttachment()`, and broadcasts enumerate `ctx.getWebSockets()`.
 */
import { bindRuntimeEnv } from "@/lib/db";
import {
  authenticate,
  handleDisconnect,
  handleMessage,
  type Connection,
  type Transport,
} from "./core";
import type { ClientMessage, ServerMessage } from "./types";

/* ------------------------------------------------------------- local types */

/** Structural view of `DurableObjectState` — avoids a global types dependency. */
interface DoState {
  acceptWebSocket(ws: HibernatableSocket): void;
  getWebSockets(): HibernatableSocket[];
}

interface HibernatableSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

interface SocketMeta {
  connId: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  rooms: string[];
}

interface RealtimeEnv {
  DB?: unknown;
  /** Neon failover connection string — mirrored writes during D1 quota outages. */
  NEON_URL?: string;
  /** Drill switch: forces D1 writes onto Neon without waiting for quota. */
  FAILOVER_FORCE?: string;
  /** Shared secret guarding the DO's /internal/broadcast endpoint. */
  SF_INTERNAL_TOKEN?: string;
  [key: string]: unknown;
}

declare const WebSocketPair: new () => { 0: unknown; 1: unknown };

/* ------------------------------------------------------------------- class */

export class Realtime {
  private readonly ctx: DoState;
  private readonly env: RealtimeEnv;
  private readonly bySocket = new Map<HibernatableSocket, Connection>();

  constructor(ctx: DoState, env: RealtimeEnv) {
    this.ctx = ctx;
    this.env = env;
  }

  /** Handles the HTTP upgrade at `/ws`. */
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Server → room push (the AI class assistant). Only reachable from
    // worker code that holds the SF_INTERNAL_TOKEN secret — the public
    // router only ever forwards /ws here.
    if (url.pathname === "/internal/broadcast") {
      const raw = this.env.SF_INTERNAL_TOKEN;
      const token = typeof raw === "string" ? raw.trim() : "";
      const presented = request.headers.get("x-sf-internal")?.trim() ?? "";
      if (!token || presented !== token) return new Response("Unauthorized", { status: 401 });
      let body: { room?: unknown; message?: unknown };
      try {
        body = (await request.json()) as { room?: unknown; message?: unknown };
      } catch {
        return new Response("Bad request", { status: 400 });
      }
      if (typeof body.room !== "string" || !body.message) {
        return new Response("Bad request", { status: 400 });
      }
      const payload = JSON.stringify({ t: "chat", room: body.room, message: body.message });
      for (const ws of this.ctx.getWebSockets()) {
        const meta = ws.deserializeAttachment() as SocketMeta | null;
        if (!meta || !meta.rooms?.includes(body.room)) continue;
        try {
          ws.send(payload);
        } catch {
          /* socket already gone */
        }
      }
      return new Response('{"ok":true}', {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    if (url.pathname !== "/ws") {
      return new Response("Not found", { status: 404 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }

    // D1 lives on the DO's own env, not in an OpenNext request scope.
    bindRuntimeEnv(this.env);

    const cookie = request.headers.get("Cookie") ?? "";
    const token = /(?:^|;\s*)sf_session=([^;\s]+)/.exec(cookie)?.[1] ?? null;
    const user = await authenticate(token);
    if (!user) return new Response("Unauthorized", { status: 401 });

    const pair = new WebSocketPair();
    const client = pair[0] as unknown as HibernatableSocket;
    const server = pair[1] as unknown as HibernatableSocket;

    const meta: SocketMeta = {
      connId: crypto.randomUUID(),
      userId: user.id,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl ?? null,
      rooms: [],
    };
    server.serializeAttachment(meta);

    // Hibernation API: the DO may sleep, and this socket stays alive.
    this.ctx.acceptWebSocket(server);
    this.bySocket.set(server, this.build(server, meta));

    // `webSocket` is a Workers-only Response field — DOM lib types omit it.
    const init = { status: 101, webSocket: client } as unknown as ResponseInit;
    return new Response(null, init);
  }

  async webSocketMessage(ws: HibernatableSocket, message: string | ArrayBuffer): Promise<void> {
    bindRuntimeEnv(this.env);
    const conn = this.connFor(ws);
    if (!conn) return;

    if (typeof message !== "string") return;
    let raw: ClientMessage;
    try {
      raw = JSON.parse(message) as ClientMessage;
    } catch {
      return;
    }
    if (!raw || typeof raw.t !== "string") return;

    try {
      await handleMessage(conn, raw, this.transport());
    } catch (err) {
      // a malformed message must never kill the socket — but it must be
      // visible in the logs, or failures hide silently.
      console.error("[realtime] message handler failed:", err);
    }
    this.persist(ws, conn);
  }

  async webSocketClose(ws: HibernatableSocket): Promise<void> {
    this.drop(ws);
  }

  async webSocketError(ws: HibernatableSocket): Promise<void> {
    this.drop(ws);
  }

  /* ------------------------------------------------------------- internals */

  private build(ws: HibernatableSocket, meta: SocketMeta): Connection {
    const conn: Connection = {
      id: meta.connId,
      userId: meta.userId,
      displayName: meta.displayName,
      avatarUrl: meta.avatarUrl,
      rooms: new Set(meta.rooms),
      send: (msg: ServerMessage) => {
        try {
          ws.send(JSON.stringify(msg));
        } catch {
          /* socket already gone */
        }
      },
      close: (code?: number, reason?: string) => {
        try {
          ws.close(code, reason);
        } catch {
          /* already closed */
        }
      },
    };
    this.bySocket.set(ws, conn);
    return conn;
  }

  /** Rehydrate a connection after the DO was evicted and woken again. */
  private connFor(ws: HibernatableSocket): Connection | null {
    const existing = this.bySocket.get(ws);
    if (existing) return existing;
    const meta = ws.deserializeAttachment() as SocketMeta | null;
    if (!meta || typeof meta.connId !== "string") return null;
    return this.build(ws, meta);
  }

  private persist(ws: HibernatableSocket, conn: Connection): void {
    const meta: SocketMeta = {
      connId: conn.id,
      userId: conn.userId,
      displayName: conn.displayName,
      avatarUrl: conn.avatarUrl,
      rooms: [...conn.rooms],
    };
    try {
      ws.serializeAttachment(meta);
    } catch {
      /* socket closing */
    }
  }

  private drop(ws: HibernatableSocket): void {
    const conn = this.bySocket.get(ws) ?? this.connFor(ws);
    this.bySocket.delete(ws);
    if (!conn) return;
    try {
      handleDisconnect(conn, this.transport());
    } catch {
      /* ignore */
    }
  }

  private transport(): Transport {
    const ctx = this.ctx;
    return {
      send(conn, msg) {
        conn.send(msg);
      },
      broadcast(room, msg, exceptConnId) {
        const payload = JSON.stringify(msg);
        for (const ws of ctx.getWebSockets()) {
          const meta = ws.deserializeAttachment() as SocketMeta | null;
          if (!meta || !meta.rooms?.includes(room)) continue;
          if (exceptConnId && meta.connId === exceptConnId) continue;
          try {
            ws.send(payload);
          } catch {
            /* socket already gone */
          }
        }
      },
      connections: () => {
        const out: Connection[] = [];
        for (const ws of ctx.getWebSockets()) {
          const conn = this.connFor(ws);
          if (conn) out.push(conn);
        }
        return out;
      },
    };
  }
}
