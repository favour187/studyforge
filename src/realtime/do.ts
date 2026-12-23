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
import { bindRuntimeEnv, queryOne, withTransaction } from "@/lib/db";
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
  storage: {
    get<T = unknown>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
    list(): Promise<Map<string, unknown>>;
    setAlarm(scheduledAt: number | Date): Promise<void>;
    getAlarm(): Promise<number | null>;
  };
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

/* ------------------------------------------------- live AI class engine */

export type LessonSegment = {
  heading: string;
  speech: string;
  board: string[];
};

/** One live class, driven by the DO alarm so it survives hibernation. */
interface ClassRun {
  classId: string;
  roomId: string;
  teacherName: string;
  aiUserId: string;
  segments: LessonSegment[];
  idx: number;
  nextAt: number;
}

const SEGMENT_GAP_MS = 2500;

/** Speech length → how long the teacher "talks" before the next part. */
function segmentDurationMs(speech: string): number {
  return Math.min(120_000, Math.max(15_000, Math.round((speech.length / 15) * 1000)));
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
    if (url.pathname === "/internal/broadcast" || url.pathname === "/internal/class/start") {
      const raw = this.env.SF_INTERNAL_TOKEN;
      const token = typeof raw === "string" ? raw.trim() : "";
      const presented = request.headers.get("x-sf-internal")?.trim() ?? "";
      if (!token || presented !== token) return new Response("Unauthorized", { status: 401 });
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return new Response("Bad request", { status: 400 });
      }

      // Start a live class: store the lesson and let the alarm drive it.
      if (url.pathname === "/internal/class/start") {
        return this.startClassRun(body);
      }

      // Two shapes:
      //   { room, message }         → legacy chat fan-out (AI recap path)
      //   { room, server: {...} }   → any ServerMessage, sent verbatim
      //                               (live-class notifications, Q&A answers)
      if (typeof body.room !== "string") return new Response("Bad request", { status: 400 });
      const msg = (body.server as Record<string, unknown> | undefined) ?? {
        t: "chat",
        room: body.room,
        message: body.message,
      };
      const payload = JSON.stringify(msg);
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

    // A student's chat in a LIVE AI class becomes a question the teacher
    // answers out loud for everyone. Best-effort: never break the chat.
    if (raw.t === "chat" && typeof raw.room === "string" && (raw.kind ?? "text") === "text") {
      if (typeof raw.body === "string" && raw.body.trim().length >= 3 && conn.userId) {
        try {
          const { answerStudentQuestion } = await import("./class-answer");
          await answerStudentQuestion(raw.room, conn.userId, conn.displayName, raw.body);
        } catch {
          /* the class continues regardless */
        }
      }
    }
  }

  async webSocketClose(ws: HibernatableSocket): Promise<void> {
    this.drop(ws);
  }

  async webSocketError(ws: HibernatableSocket): Promise<void> {
    this.drop(ws);
  }

  /* -------------------------------------------------- live AI class engine */

  /** POST /internal/class/start {classId, roomId, teacherName, aiUserId, segments} */
  private async startClassRun(body: Record<string, unknown>): Promise<Response> {
    const classId = typeof body.classId === "string" ? body.classId : "";
    const roomId = typeof body.roomId === "string" ? body.roomId : "";
    const teacherName = typeof body.teacherName === "string" ? body.teacherName : "AI Teacher";
    const aiUserId = typeof body.aiUserId === "string" ? body.aiUserId : "";
    const segments = Array.isArray(body.segments) ? (body.segments as LessonSegment[]) : [];
    if (!classId || !roomId || !aiUserId || !segments.length) {
      return new Response("Bad request", { status: 400 });
    }

    bindRuntimeEnv(this.env);
    const run: ClassRun = {
      classId,
      roomId,
      teacherName,
      aiUserId,
      segments: segments
        .filter((s) => s && typeof s.speech === "string" && typeof s.heading === "string")
        .slice(0, 12),
      idx: 0,
      nextAt: Date.now() + 1500,
    };
    if (!run.segments.length) return new Response("Bad request", { status: 400 });
    await this.ctx.storage.put(`class:${roomId}`, run);
    await this.armAlarm();

    this.broadcastServer(roomId, {
      t: "class_started",
      room: roomId,
      classId,
      teacherName,
      subjectName: typeof body.subjectName === "string" ? body.subjectName : "",
      topic: typeof body.topic === "string" ? body.topic : "",
    });
    return new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json" } });
  }

  /** Set the DO alarm to the earliest pending class wake-up. */
  private async armAlarm(): Promise<void> {
    let next: number | null = null;
    for (const key of await this.ctx.storage.list()) {
      if (!key[0].startsWith("class:")) continue;
      const run = key[1] as ClassRun;
      if (typeof run?.nextAt === "number" && (next === null || run.nextAt < next)) {
        next = run.nextAt;
      }
    }
    const current = await this.ctx.storage.getAlarm();
    if (next === null) {
      if (current !== null) await this.ctx.storage.setAlarm(Date.now() + 60_000);
      return;
    }
    if (current === null || Math.abs(current - next) > 1000) {
      await this.ctx.storage.setAlarm(next);
    }
  }

  /** The teacher's heartbeat: speak one segment, write the board, wait. */
  async alarm(): Promise<void> {
    bindRuntimeEnv(this.env);
    const now = Date.now();
    let touched = false;
    for (const [key, value] of await this.ctx.storage.list()) {
      if (!key.startsWith("class:")) continue;
      const run = value as ClassRun;
      if (typeof run?.nextAt !== "number" || run.nextAt > now) continue;
      touched = true;

      if (run.idx >= run.segments.length) {
        await this.endClassRun(key, run);
        continue;
      }

      const seg = run.segments[run.idx];
      const durationMs = segmentDurationMs(seg.speech);
      try {
        await this.emitSegment(run, seg);
        this.broadcastServer(run.roomId, {
          t: "teacher_segment",
          room: run.roomId,
          classId: run.classId,
          teacherName: run.teacherName,
          position: run.idx + 1,
          heading: seg.heading,
          speech: seg.speech,
          durationMs,
        });
      } catch (err) {
        console.error("[class] segment emit failed:", err);
      }

      run.idx += 1;
      run.nextAt = now + durationMs + SEGMENT_GAP_MS;
      await this.ctx.storage.put(key, run);
    }
    if (touched) await this.armAlarm();
  }

  /** The teacher writes the segment's board lines — persisted like any op. */
  private async emitSegment(run: ClassRun, seg: LessonSegment): Promise<void> {
    const ops: { type: string; payload: Record<string, unknown> }[] = [];
    // Always start the segment from a clean board — covers both a fresh
    // class (stale room content) and a replayed one (previous run's board).
    ops.push({ type: "clear", payload: { id: crypto.randomUUID(), type: "clear", author: run.aiUserId } });
    // Board rows: split long lines into ~48-char pieces so nothing wraps
    // (a wrapped line overlaps the row below), cap the total, and space the
    // rows so the writing never covers the whole board.
    const rows: { text: string; heading: boolean }[] = [];
    for (const line of seg.board.filter((l) => l && l.trim()).slice(0, 6)) {
      const heading = line.startsWith("# ");
      const clean = (heading ? line.slice(2) : line).trim();
      for (let j = 0; j < clean.length && rows.length < 7; j += 48) {
        rows.push({ text: clean.slice(j, j + 48), heading: heading && j === 0 });
      }
    }
    rows.slice(0, 7).forEach((row, i) => {
      ops.push({
        type: "text",
        payload: {
          id: crypto.randomUUID(),
          type: "text",
          x: 0.06,
          y: 0.08 + i * 0.11,
          w: 0.88,
          text: row.text,
          color: row.heading ? "#4338CA" : "#0F172A",
          fontSize: row.heading ? 22 : 16,
          author: run.aiUserId,
        },
      });
    });

    for (const op of ops) {
      const seq = await withTransaction(async (tx) => {
        const { rows: docRows } = await tx.query<{ id: string }>(
          `INSERT INTO whiteboard_documents (room_id, created_by)
           VALUES (?1,?2)
           ON CONFLICT (room_id) DO UPDATE SET updated_at = datetime('now')
           RETURNING id`,
          [run.roomId, run.aiUserId],
        );
        const docId = docRows[0].id;
        const { rows } = await tx.query<{ seq: number }>(
          `UPDATE whiteboard_documents SET seq = seq + 1, updated_at = datetime('now')
            WHERE id = ?1 RETURNING seq`,
          [docId],
        );
        const seq = rows[0].seq;
        await tx.query(
          `INSERT INTO whiteboard_events (doc_id, seq, actor_id, type, payload)
           VALUES (?1,?2,?3,?4,?5)`,
          [docId, seq, run.aiUserId, op.type, JSON.stringify(op.payload)],
        );
        if (op.type === "clear") {
          await tx.query(`UPDATE whiteboard_documents SET cleared_at = datetime('now') WHERE id = ?1`, [docId]);
        }
        return { seq };
      });
      this.broadcastServer(run.roomId, {
        t: "wb_op",
        room: run.roomId,
        op: { ...op.payload, seq: seq.seq, at: new Date().toISOString() } as never,
      });
    }
  }

  private async endClassRun(key: string, run: ClassRun): Promise<void> {
    await this.ctx.storage.delete(key);
    this.broadcastServer(run.roomId, { t: "class_ended", room: run.roomId, classId: run.classId });
    try {
      await queryOne(
        `UPDATE ai_classes SET status = 'ended', ended_at = datetime('now') WHERE id = ?1 AND status = 'live'`,
        [run.classId],
      );
    } catch {
      /* status flip is best-effort */
    }
  }

  /** Push one ServerMessage to every socket subscribed to a room. */
  private broadcastServer(roomId: string, msg: unknown): void {
    const payload = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as SocketMeta | null;
      if (!meta || !meta.rooms?.includes(roomId)) continue;
      try {
        ws.send(payload);
      } catch {
        /* socket already gone */
      }
    }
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
