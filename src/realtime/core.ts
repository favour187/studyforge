/**
 * Platform-agnostic realtime core.
 *
 * Responsibilities:
 *  - authenticate a connection (session cookie → user)
 *  - subscribe/unsubscribe rooms and assemble room state from Postgres
 *  - persist chat messages and whiteboard operations (single source of truth)
 *  - fan out events to the local transport (Node WS server / Durable Object)
 *
 * The transport supplies two functions: `sendTo(socket)` and `broadcast(room)`.
 * Both the Node WS server and a Cloudflare Durable Object implementation reuse
 * this file, so message handling is written exactly once.
 */
import { query, queryOne, withTransaction } from "@/lib/db";
import { getUserByToken } from "@/lib/auth";
import {
  loadNeonRoomExtras,
  neonMembership,
  neonRoomById,
  neonDisplayName,
  failoverWindowActive,
} from "@/lib/failover";

/* --------------------------------------------- cross-store row lookups */

/**
 * Membership/permission checks run on every chat message and stroke. A
 * participant who joined during a D1 quota outage lives only in the Neon
 * mirror, so every D1 miss falls back there — through one helper, so the
 * blast radius of "which store holds the row" stays in one place.
 */
async function participantRow(
  roomId: string,
  userId: string,
): Promise<{ role: Participant["role"]; status: string; write_access: Participant["writeAccess"] } | null> {
  const d1 = await queryOne<{ role: Participant["role"]; status: string; write_access: Participant["writeAccess"] }>(
    `SELECT role, status, write_access FROM room_participants WHERE room_id = ?1 AND user_id = ?2`,
    [roomId, userId],
  );
  if (d1) return d1;
  if (await failoverWindowActive()) {
    return (await neonMembership(roomId, userId)) as unknown as {
      role: Participant["role"];
      status: string;
      write_access: Participant["writeAccess"];
    } | null;
  }
  return null;
}

/** Room row from D1, falling back to the mirror for outage-created rooms. */
async function roomRow(roomId: string): Promise<{
  id: string;
  name: string;
  owner_id: string;
  archived_at: Date | null;
  visibility: string;
  focused_question_id: string | null;
} | null> {
  const d1 = await queryOne<{
    id: string;
    name: string;
    owner_id: string;
    archived_at: Date | null;
    visibility: string;
    focused_question_id: string | null;
  }>(`SELECT id, name, owner_id, archived_at, visibility, focused_question_id FROM study_rooms WHERE id = ?1`, [
    roomId,
  ]);
  if (d1) return d1;
  if (await failoverWindowActive()) {
    return (await neonRoomById(roomId)) as unknown as Awaited<ReturnType<typeof roomRow>>;
  }
  return null;
}
import type {
  ClientMessage,
  Participant,
  RoomMessage,
  RoomState,
  ServerMessage,
  WbOp,
  PersistedWbOp,
} from "./types";

/**
 * D1 returns datetime('now') columns as "YYYY-MM-DD HH:MM:SS" strings (UTC, no
 * zone), while Neon returns Date objects. Normalise both so the room never
 * crashes on a string timestamp (that 500'd any room with chat history).
 */
function dbDate(v: Date | string | null | undefined): Date {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? new Date(0) : v;
  const s = String(v ?? "");
  const d = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? `${s.replace(" ", "T")}Z` : s);
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}

export type Connection = {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  rooms: Set<string>;
  send: (msg: ServerMessage) => void;
  close: (code?: number, reason?: string) => void;
};

export type Transport = {
  /** Deliver to one connection. */
  send: (conn: Connection, msg: ServerMessage) => void;
  /** Deliver to every connection currently subscribed to a room (optionally skip one). */
  broadcast: (room: string, msg: ServerMessage, exceptConnId?: string) => void;
  /** All connections (for presence bookkeeping). */
  connections: () => Iterable<Connection>;
};

const TYPING_COOLDOWN_MS = 2000;
const lastTypingSent = new Map<string, number>();

/* ------------------------------------------------------------ authentication */

export async function authenticate(token: string | undefined | null) {
  if (!token) return null;
  const user = await getUserByToken(token);
  if (!user) return null;
  return user;
}

/* ---------------------------------------------------------------- room state */

export async function loadRoomState(roomId: string, userId: string): Promise<RoomState | null> {
  const room = await roomRow(roomId);
  if (!room) return null;

  // Access: owner, active participant, or a public room anyone can peek into
  const membership = await participantRow(roomId, userId);
  const isMember = membership?.status === "active";
  if (!isMember && room.visibility !== "public" && room.owner_id !== userId) {
    return null;
  }

  const stateTuple = await Promise.all([
    query<{
      user_id: string;
      display_name: string;
      avatar_url: string | null;
      role: Participant["role"];
      write_access: Participant["writeAccess"];
      joined_at: Date;
    }>(
      `SELECT p.user_id, pr.display_name, pr.avatar_url, p.role, p.write_access, p.joined_at
         FROM room_participants p
         JOIN profiles pr ON pr.user_id = p.user_id
        WHERE p.room_id = ?1 AND p.status = 'active'
        ORDER BY p.joined_at ASC`,
      [roomId],
    ),
    query<{
      id: string;
      user_id: string | null;
      display_name: string | null;
      avatar_url: string | null;
      kind: RoomMessage["kind"];
      body: string;
      payload: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT m.id, m.user_id, pr.display_name, pr.avatar_url, m.kind, m.body, m.payload, m.created_at
         FROM room_messages m
         LEFT JOIN profiles pr ON pr.user_id = m.user_id
        WHERE m.room_id = ?1
        ORDER BY m.created_at DESC
        LIMIT 60`,
      [roomId],
    ),
    query<{ seq: number; type: string; payload: Record<string, unknown>; actor_id: string | null; created_at: Date }>(
      `SELECT seq, type, payload, actor_id, created_at
         FROM whiteboard_events
        WHERE doc_id = (SELECT id FROM whiteboard_documents WHERE room_id = ?1)
        ORDER BY seq ASC
        LIMIT 3000`,
      [roomId],
    ),
    room.focused_question_id
      ? queryOne<{
          id: string;
          stem: string;
          subject_name: string;
        }>(`SELECT q.id, q.stem, s.name AS subject_name FROM questions q JOIN subjects s ON s.id = q.subject_id WHERE q.id = ?1`, [
            room.focused_question_id,
          ])
      : Promise.resolve(null),
  ]);
  let participants = stateTuple[0];
  let messages = stateTuple[1];
  let ops = stateTuple[2];
  const focused = stateTuple[3];

  const online = new Map<string, boolean>();

  // Rows written to the Neon mirror during a D1 quota outage: merge them in
  // so a DO restart (or a fresh subscriber) still sees the outage's people,
  // chat and strokes. Synced rows are excluded, so nothing double-replays
  // after syncback lands.
  {
    const extras = await loadNeonRoomExtras(roomId);
    if (extras) {
      const byUser = new Map(participants.map((p) => [p.user_id, p]));
      for (const p of extras.participants) {
        byUser.set(p.user_id, {
          user_id: p.user_id,
          display_name: p.display_name ?? "Member",
          avatar_url: p.avatar_url,
          role: p.role as Participant["role"],
          write_access: p.write_access as Participant["writeAccess"],
          joined_at: p.joined_at,
        });
      }
      participants = [...byUser.values()].sort((a, b) => dbDate(a.joined_at).getTime() - dbDate(b.joined_at).getTime());

      messages = [...messages, ...extras.messages.map((m) => ({
        ...m,
        kind: m.kind as RoomMessage["kind"],
        payload: (m.payload ?? {}) as Record<string, unknown>,
      }))]
        .sort((a, b) => dbDate(b.created_at).getTime() - dbDate(a.created_at).getTime())
        .slice(0, 60);

      ops = [...ops, ...extras.events.map((e) => ({
        ...e,
        payload: (e.payload ?? {}) as Record<string, unknown>,
      }))].sort((a, b) => dbDate(a.created_at).getTime() - dbDate(b.created_at).getTime()).slice(-3000);
    }
  }

  // Focused question options
  let focusedQuestion: RoomState["focusedQuestion"] = null;
  if (focused) {
    const options = await query<{ id: string; label: string; text: string }>(
      `SELECT id, label, text FROM question_options WHERE question_id = ?1 ORDER BY position`,
      [focused.id],
    );
    focusedQuestion = { id: focused.id, stem: focused.stem, subjectName: focused.subject_name, options };
  }

  return {
    roomId: room.id,
    name: room.name,
    participants: participants.map((p) => ({
      userId: p.user_id,
      displayName: p.display_name,
      avatarUrl: p.avatar_url,
      role: p.role,
      // Owners and moderators may always draw, whatever the column says.
      writeAccess: p.role === "participant" ? p.write_access : "granted",
      online: online.get(p.user_id) ?? false,
    })),
    messages: messages
      .map((m) => ({
        id: m.id,
        roomId,
        userId: m.user_id,
        displayName: m.display_name ?? (m.payload?.ai ? "StudyForge AI" : "Deleted user"),
        avatarUrl: m.avatar_url,
        kind: m.kind,
        body: m.body,
        payload: m.payload ?? {},
        createdAt: dbDate(m.created_at).toISOString(),
      }))
      .reverse(),
    whiteboard: ops.map((o) => ({
      ...(o.payload as unknown as WbOp),
      seq: o.seq,
      at: dbDate(o.created_at).toISOString(),
    })),
    focusedQuestionId: room.focused_question_id,
    focusedQuestion,
  };
}

/* -------------------------------------------------------------- presence map */

type PresenceEntry = {
  displayName: string;
  avatarUrl: string | null;
  role: Participant["role"];
  writeAccess: Participant["writeAccess"];
  count: number;
};

const roomPresence = new Map<string, Map<string, PresenceEntry>>();

function presenceList(roomId: string): Participant[] {
  const m = roomPresence.get(roomId);
  if (!m) return [];
  return [...m.entries()].map(([userId, v]) => ({
    userId,
    displayName: v.displayName,
    avatarUrl: v.avatarUrl,
    role: v.role,
    writeAccess: v.role === "participant" ? v.writeAccess : "granted",
    online: true,
  }));
}

async function refreshPresence(roomId: string, transport: Transport) {
  // Merge DB membership with live connections so nobody disappears mid-refresh
  const members = await query<{
    user_id: string;
    display_name: string;
    avatar_url: string | null;
    role: Participant["role"];
    write_access: Participant["writeAccess"];
  }>(
    `SELECT p.user_id, pr.display_name, pr.avatar_url, p.role, p.write_access
       FROM room_participants p JOIN profiles pr ON pr.user_id = p.user_id
      WHERE p.room_id = ?1 AND p.status = 'active'`,
    [roomId],
  );
  const live = roomPresence.get(roomId) ?? new Map();
  const merged = new Map<string, Participant>();
  for (const m of members) {
    merged.set(m.user_id, {
      userId: m.user_id,
      displayName: m.display_name,
      avatarUrl: m.avatar_url,
      role: m.role,
      writeAccess: m.role === "participant" ? m.write_access : "granted",
      online: live.has(m.user_id),
    });
  }
  for (const [userId, v] of live) {
    if (!merged.has(userId)) {
      merged.set(userId, {
        userId,
        displayName: v.displayName,
        avatarUrl: v.avatarUrl,
        role: v.role,
        writeAccess: v.role === "participant" ? v.writeAccess : "granted",
        online: true,
      });
    } else {
      const p = merged.get(userId)!;
      p.online = true;
    }
  }
  transport.broadcast(roomId, { t: "presence", room: roomId, participants: [...merged.values()] });
}

/** True when this user may draw right now (owner/moderator, or granted access). */
export async function canUserWrite(roomId: string, userId: string): Promise<boolean> {
  const room = await roomRow(roomId);
  if (!room) return false;
  if (room.owner_id === userId) return true;
  const p = await participantRow(roomId, userId);
  if (!p || p.status !== "active") return false;
  return p.role !== "participant" || p.write_access === "granted";
}

/* ------------------------------------------------------------------ handlers */

export async function handleMessage(
  conn: Connection,
  raw: ClientMessage,
  transport: Transport,
): Promise<void> {
  switch (raw.t) {
    case "ping":
      conn.send({ t: "pong" });
      return;

    case "typing": {
      const now = Date.now();
      const key = `${conn.id}:${raw.room}`;
      if (now - (lastTypingSent.get(key) ?? 0) < TYPING_COOLDOWN_MS) return;
      lastTypingSent.set(key, now);
      transport.broadcast(
        raw.room,
        { t: "typing", room: raw.room, userId: conn.userId, displayName: conn.displayName },
        conn.id,
      );
      return;
    }

    case "subscribe": {
      const state = await loadRoomState(raw.room, conn.userId);
      if (!state) {
        conn.send({ t: "error", code: "forbidden", message: "You cannot access this room." });
        return;
      }
      conn.rooms.add(raw.room);

      // presence bookkeeping
      let m = roomPresence.get(raw.room);
      if (!m) {
        m = new Map();
        roomPresence.set(raw.room, m);
      }
      const existing = m.get(conn.userId);
      const me = state.participants.find((p) => p.userId === conn.userId);
      m.set(conn.userId, {
        displayName: conn.displayName,
        avatarUrl: conn.avatarUrl,
        role: me?.role ?? "participant",
        writeAccess: me?.writeAccess ?? "none",
        count: (existing?.count ?? 0) + 1,
      });

      conn.send({ t: "subscribed", state });
      await refreshPresence(raw.room, transport);
      return;
    }

    case "unsubscribe": {
      conn.rooms.delete(raw.room);
      releasePresence(raw.room, conn.userId, transport);
      return;
    }

    case "chat": {
      const body = raw.body.trim();
      if (!body || body.length > 2000) {
        conn.send({ t: "error", code: "bad_message", message: "Message is empty or too long." });
        return;
      }
      // Membership check via the shared cross-store lookup: a joiner from
      // during an outage has their participant row in the Neon mirror.
      const room = await roomRow(raw.room);
      const me = room ? await participantRow(raw.room, conn.userId) : null;
      const allowed =
        !!room && !room.archived_at && (room.visibility === "public" || (me && me.status === "active"));
      if (!allowed) {
        conn.send({ t: "error", code: "forbidden", message: "You are not a member of this room." });
        return;
      }

      const row = await queryOne<{ id: string; created_at: Date }>(
        `INSERT INTO room_messages (room_id, user_id, kind, body, payload)
         VALUES (?1,?2,?3,?4,?5) RETURNING id, created_at`,
        [raw.room, conn.userId, raw.kind ?? "text", body, JSON.stringify(raw.payload ?? {})],
      );
      if (!row) return;

      const message: RoomMessage = {
        id: row.id,
        roomId: raw.room,
        userId: conn.userId,
        displayName: conn.displayName,
        avatarUrl: conn.avatarUrl,
        kind: raw.kind ?? "text",
        body,
        payload: raw.payload ?? {},
        createdAt: dbDate(row.created_at).toISOString(),
        tempId: raw.tempId,
      };

      transport.broadcast(raw.room, { t: "chat", room: raw.room, message });
      return;
    }

    case "wb_op": {
      const op = raw.op;
      if (!op || typeof op !== "object" || !op.id) {
        conn.send({ t: "error", code: "bad_op", message: "Invalid whiteboard operation." });
        return;
      }

      // Drawing needs explicit write access. Previously a public room let any
      // connection draw — that is exactly what the host-approval flow closes.
      if (!(await canUserWrite(raw.room, conn.userId))) {
        conn.send({
          t: "error",
          code: "forbidden",
          message: "Ask the host for permission to draw in this room.",
        });
        return;
      }

      // Author is always the connection, never a client-supplied value
      const authored: WbOp = { ...op, author: conn.userId } as WbOp;

      const persisted = await withTransaction(async (tx) => {
        const { rows: docRows } = await tx.query<{ id: string }>(
          `INSERT INTO whiteboard_documents (room_id, created_by)
           VALUES (?1,?2)
           ON CONFLICT (room_id) DO UPDATE SET updated_at = datetime('now')
           RETURNING id`,
          [raw.room, conn.userId],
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
          [docId, seq, conn.userId, authored.type, JSON.stringify(authored)],
        );
        if (authored.type === "clear") {
          await tx.query(`UPDATE whiteboard_documents SET cleared_at = datetime('now') WHERE id = ?1`, [docId]);
        }
        return { seq };
      });

      const out: PersistedWbOp = {
        ...authored,
        seq: persisted.seq,
        at: new Date().toISOString(),
      };
      transport.broadcast(raw.room, { t: "wb_op", room: raw.room, op: out });
      return;
    }

    case "rtc": {
      // Voice signaling between two participants. Relay to the target
      // connection ONLY — offers/answers/ICE must never fan out.
      if (typeof raw.to !== "string" || !raw.to || !raw.data || typeof raw.data !== "object") {
        return;
      }
      const target = [...transport.connections()].find((c) => c.userId === raw.to);
      if (!target || target.id === conn.id) return;
      target.send({
        t: "rtc",
        room: raw.room,
        from: conn.userId,
        fromName: conn.displayName,
        data: raw.data,
      });
      return;
    }

    case "focus": {
      const room = await roomRow(raw.room);
      const me = room ? await participantRow(raw.room, conn.userId) : null;
      const allowed =
        !!room && (room.owner_id === conn.userId || me?.role === "owner" || me?.role === "moderator");
      if (!allowed) {
        conn.send({ t: "error", code: "forbidden", message: "Only hosts can set the focus question." });
        return;
      }

      if (raw.questionId) {
        const inRoom = await queryOne(
          `SELECT 1 FROM questions q
            WHERE q.id = ?1
              AND (q.subject_id = (SELECT subject_id FROM study_rooms WHERE id = ?2)
                   OR q.exam_id = (SELECT exam_id FROM study_rooms WHERE id = ?2)
                   OR (SELECT subject_id FROM study_rooms WHERE id = ?2) IS NULL)`,
          [raw.questionId, raw.room],
        );
        if (!inRoom) {
          // Allow any active question — subject binding is a nicety, not a gate
          const active = await queryOne(`SELECT 1 FROM questions WHERE id = ?1 AND is_active`, [raw.questionId]);
          if (!active) {
            conn.send({ t: "error", code: "bad_question", message: "Question not found." });
            return;
          }
        }
      }

      await query(`UPDATE study_rooms SET focused_question_id = ?2, updated_at = datetime('now') WHERE id = ?1`, [
        raw.room,
        raw.questionId ?? null,
      ]);

      let question: RoomState["focusedQuestion"] = null;
      if (raw.questionId) {
        const q = await queryOne<{ id: string; stem: string; subject_name: string }>(
          `SELECT q.id, q.stem, s.name AS subject_name FROM questions q JOIN subjects s ON s.id = q.subject_id WHERE q.id = ?1`,
          [raw.questionId],
        );
        if (q) {
          const options = await query<{ id: string; label: string; text: string }>(
            `SELECT id, label, text FROM question_options WHERE question_id = ?1 ORDER BY position`,
            [q.id],
          );
          question = { id: q.id, stem: q.stem, subjectName: q.subject_name, options };
        }
      }

      transport.broadcast(raw.room, {
        t: "focus",
        room: raw.room,
        questionId: raw.questionId ?? null,
        question,
      });
      return;
    }

    /* ---------------------------------------------------- whiteboard access */

    case "ask_write": {
      const me = await participantRow(raw.room, conn.userId);
      if (!me || me.status !== "active") {
        conn.send({ t: "error", code: "forbidden", message: "Join the room before asking to draw." });
        return;
      }
      if (me.role !== "participant") {
        // Hosts and moderators already draw — nothing to ask for.
        conn.send({ t: "write_access", room: raw.room, userId: conn.userId, access: "granted", by: conn.userId });
        return;
      }
      if (me.write_access === "granted") {
        conn.send({ t: "write_access", room: raw.room, userId: conn.userId, access: "granted", by: conn.userId });
        return;
      }
      // `requested` is sticky so a refresh doesn't lose the queue position,
      // but we only announce the first time to keep chat readable.
      const firstAsk = me.write_access !== "requested";
      // Upsert (not bare UPDATE) so the change survives whichever store
      // holds the row: during a D1 quota outage this lands in Neon, and a
      // bare UPDATE there would silently miss a D1-resident participant.
      await query(
        `INSERT INTO room_participants (room_id, user_id, role, status, write_access, joined_at)
         VALUES (?1, ?2, 'participant', 'active', 'requested', datetime('now'))
         ON CONFLICT (room_id, user_id) DO UPDATE SET write_access = excluded.write_access`,
        [raw.room, conn.userId],
      );

      if (firstAsk) {
        await query(`INSERT INTO room_messages (room_id, user_id, kind, body) VALUES (?1,?2,'system',?3)`, [
          raw.room,
          conn.userId,
          `${conn.displayName} asked the host for permission to draw`,
        ]);
      }

      transport.broadcast(raw.room, {
        t: "write_access",
        room: raw.room,
        userId: conn.userId,
        access: "requested",
        by: conn.userId,
      });
      return;
    }

    case "set_write": {
      const target = raw.userId?.trim();
      if (!target || (raw.access !== "granted" && raw.access !== "denied")) {
        conn.send({ t: "error", code: "bad_op", message: "Invalid permission change." });
        return;
      }

      const room = await roomRow(raw.room);
      const me = room ? await participantRow(raw.room, conn.userId) : null;
      const isPrivileged = !!room && (room.owner_id === conn.userId || me?.role === "owner" || me?.role === "moderator");
      if (!isPrivileged) {
        conn.send({ t: "error", code: "forbidden", message: "Only the host can allow people to draw." });
        return;
      }
      if (target === conn.userId) {
        conn.send({ t: "error", code: "bad_op", message: "You already have permission to draw." });
        return;
      }

      const targetP = await participantRow(raw.room, target);
      if (!targetP || targetP.status !== "active") {
        conn.send({ t: "error", code: "not_found", message: "That person is not in this room." });
        return;
      }
      let targetName: string | null = null;
      {
        const prof = await queryOne<{ display_name: string | null }>(
          `SELECT display_name FROM profiles WHERE user_id = ?1`,
          [target],
        );
        targetName = prof?.display_name ?? (await neonDisplayName(target));
      }

      await query(
        `INSERT INTO room_participants (room_id, user_id, role, status, write_access, joined_at)
         VALUES (?1, ?2, 'participant', 'active', ?3, datetime('now'))
         ON CONFLICT (room_id, user_id) DO UPDATE SET write_access = excluded.write_access`,
        [raw.room, target, raw.access],
      );

      const name = targetName ?? "A member";
      await query(`INSERT INTO room_messages (room_id, user_id, kind, body) VALUES (?1,?2,'system',?3)`, [
        raw.room,
        conn.userId,
        raw.access === "granted"
          ? `The host allowed ${name} to draw on the board`
          : `The host declined ${name}'s request to draw`,
      ]);

      transport.broadcast(raw.room, {
        t: "write_access",
        room: raw.room,
        userId: target,
        access: raw.access,
        by: conn.userId,
      });
      return;
    }

    default:
      return;
  }
}

function releasePresence(roomId: string, userId: string, transport: Transport) {
  const m = roomPresence.get(roomId);
  if (!m) return;
  const entry = m.get(userId);
  if (!entry) return;
  // Multiple tabs from one user: only drop them when the last tab leaves
  if (entry.count > 1) {
    entry.count -= 1;
    return;
  }
  m.delete(userId);
  if (m.size === 0) roomPresence.delete(roomId);
  void refreshPresence(roomId, transport);
}

/** Call when a socket closes. */
export function handleDisconnect(conn: Connection, transport: Transport) {
  for (const roomId of [...conn.rooms]) {
    releasePresence(roomId, conn.userId, transport);
  }
  conn.rooms.clear();
}
