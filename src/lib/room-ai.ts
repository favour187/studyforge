/**
 * StudyForge AI in the classroom.
 *
 * Two jobs:
 *  - RECAP: any member can ask for a summary of the class so far; the AI
 *    reads the recent chat and board text, then posts a recap message into
 *    the room chat (POST /api/rooms/[id]/ai).
 *  - FOLLOW-UP: the hourly cron looks for classrooms whose teacher has gone
 *    quiet for 3+ days and posts a gentle nudge with what to practise next —
 *    the class never stalls just because the teacher forgot. At most one AI
 *    follow-up per room per 7 days.
 *
 * AI messages are ordinary `room_messages` rows: kind='system', user_id
 * NULL, payload {ai: true, title, aiKind} — they persist, replay on reload,
 * and flow through the failover layer like any other write.
 */
import { chat } from "@/lib/ai";
import { query, queryOne } from "@/lib/db";
import { broadcastRoomMessage } from "@/lib/realtime-server";
import type { RoomMessage } from "@/realtime/types";

export const AI_DISPLAY_NAME = "StudyForge AI";

const RECAP_SYSTEM = [
  "You are StudyForge AI, the class assistant in a Nigerian exam-prep study room (WAEC, NECO, JAMB senior-secondary level).",
  "Write a CLASS RECAP message the whole class will read in the chat.",
  "Plain text only — no markdown headings, no asterisks; short lines and simple dashes are fine.",
  "Cover, in this order:",
  "1. What the class covered (from the chat and board text given below).",
  "2. Key points and formulas: each formula on its own line, every symbol defined in plain words with its S.I. unit.",
  "3. Anything the class settled or decided.",
  "4. 'Next steps': one or two concrete things to practise before the next class, tied to the Nigerian syllabus.",
  "Under 160 words. Warm, encouraging, teacher-like. Never invent topics that were not discussed — if the material is thin, summarise what exists and suggest how to start.",
].join("\n");

const FOLLOWUP_SYSTEM = [
  "You are StudyForge AI, the class assistant in a Nigerian exam-prep study room (WAEC, NECO, JAMB senior-secondary level).",
  "The teacher of this class has not posted for a few days. Write a short FOLLOW-UP message for the students.",
  "Plain text only — no markdown. Under 120 words. Warm and encouraging, never scolding.",
  "Acknowledge the pause in one line, recap in one line where the class stopped (from the material given), then give one or two concrete syllabus-based things to practise now, and end by inviting the teacher to pick the class back up whenever they can.",
  "Never invent topics that were not discussed.",
].join("\n");

function normaliseDate(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(`${String(v)}Z`).toISOString();
}

/** Milliseconds since epoch for D1/Neon date columns (Date or text). */
function asMs(v: Date | string | null | undefined): number {
  if (v == null) return 0;
  if (v instanceof Date) return v.getTime();
  const s = String(v);
  return Date.parse(s.length === 19 ? `${s}Z` : s) || 0;
}

async function postAiMessage(
  roomId: string,
  body: string,
  meta: { title: string; aiKind: "recap" | "followup" },
): Promise<RoomMessage> {
  const payload = { ai: true, title: meta.title, aiKind: meta.aiKind };
  const row = await queryOne<{ id: string; created_at: Date | string }>(
    `INSERT INTO room_messages (room_id, user_id, kind, body, payload)
     VALUES (?1, NULL, 'system', ?2, ?3) RETURNING id, created_at`,
    [roomId, body, JSON.stringify(payload)],
  );
  if (!row) throw new Error("Could not save the AI message.");
  const message: RoomMessage = {
    id: row.id,
    roomId,
    userId: null,
    displayName: AI_DISPLAY_NAME,
    avatarUrl: null,
    kind: "system",
    body,
    payload,
    createdAt: normaliseDate(row.created_at),
  };
  await broadcastRoomMessage(roomId, message);
  return message;
}

async function loadTranscript(roomId: string): Promise<{ lines: string[]; hasContent: boolean }> {
  const messages = await query<{ body: string; display_name: string | null }>(
    `SELECT m.body, pr.display_name
       FROM room_messages m LEFT JOIN profiles pr ON pr.user_id = m.user_id
      WHERE m.room_id = ?1 AND m.kind != 'system'
      ORDER BY m.created_at DESC LIMIT 40`,
    [roomId],
  );
  const boardTexts = await query<{ text: string | null }>(
    `SELECT json_extract(payload, '$.text') AS text FROM whiteboard_events
      WHERE type = 'text' AND doc_id = (SELECT id FROM whiteboard_documents WHERE room_id = ?1)
      ORDER BY seq DESC LIMIT 12`,
    [roomId],
  );
  const strokes = await queryOne<{ n: number }>(
    `SELECT count(*) AS n FROM whiteboard_events
      WHERE type = 'stroke' AND doc_id = (SELECT id FROM whiteboard_documents WHERE room_id = ?1)`,
    [roomId],
  );

  const lines: string[] = [];
  for (const m of messages.reverse()) {
    lines.push(`${m.display_name ?? "Student"}: ${m.body.slice(0, 300)}`);
  }
  const texts = boardTexts.map((r) => (r.text ?? "").trim()).filter(Boolean).reverse();
  if (texts.length) {
    lines.push(`Text written on the board:\n${texts.map((t) => `- ${t.slice(0, 200)}`).join("\n")}`);
  }
  const strokeCount = Number(strokes?.n ?? 0);
  if (strokeCount) lines.push(`(${strokeCount} drawing strokes were also made on the board.)`);

  return { lines, hasContent: lines.length > 0 };
}

/** Summarise the class so far and post the recap as a chat message. */
export async function generateRecap(roomId: string, roomName: string): Promise<RoomMessage> {
  const t = await loadTranscript(roomId);
  if (!t.hasContent) throw new Error("nothing-to-recap");
  const res = await chat({
    messages: [
      { role: "system", content: RECAP_SYSTEM },
      { role: "user", content: [`Class: ${roomName}`, "", ...t.lines].join("\n") },
    ],
    purpose: "generate",
    temperature: 0.4,
  });
  const body =
    res.content.trim().slice(0, 1800) || "I could not summarise this class yet — please try again in a moment.";
  return postAiMessage(roomId, body, { title: "Class recap", aiKind: "recap" });
}

/**
 * Cron job: nudge classrooms whose teacher has been quiet for 3+ days.
 * Skips rooms with no active participants and rooms the AI already nudged
 * in the last 7 days.
 */
export async function runRoomFollowUps(maxRooms = 10): Promise<{ room: string; name: string }[]> {
  const candidates = await query<{
    id: string;
    name: string;
    owner_id: string;
    participants: number;
    owner_msg_at: Date | string | null;
    owner_board_at: Date | string | null;
    ai_at: Date | string | null;
    created_at: Date | string;
  }>(
    `SELECT r.id, r.name, r.owner_id, r.created_at,
            (SELECT count(*) FROM room_participants p WHERE p.room_id = r.id AND p.status = 'active') AS participants,
            (SELECT max(m.created_at) FROM room_messages m
               WHERE m.room_id = r.id AND m.user_id = r.owner_id) AS owner_msg_at,
            (SELECT max(e.created_at) FROM whiteboard_events e
               JOIN whiteboard_documents d ON d.id = e.doc_id
              WHERE d.room_id = r.id AND e.actor_id = r.owner_id) AS owner_board_at,
            (SELECT max(m2.created_at) FROM room_messages m2
              WHERE m2.room_id = r.id AND m2.kind = 'system'
                AND json_extract(m2.payload, '$.ai') = 1) AS ai_at
       FROM study_rooms r
      WHERE r.archived_at IS NULL
      ORDER BY r.created_at DESC
      LIMIT 500`,
  );

  const now = Date.now();
  const quietMs = 3 * 24 * 3600_000;
  const cooldownMs = 7 * 24 * 3600_000;
  const due = candidates
    .filter((r) => {
      if (!r.participants) return false;
      const lastOwner = Math.max(asMs(r.owner_msg_at), asMs(r.owner_board_at), asMs(r.created_at));
      const lastAi = asMs(r.ai_at);
      return now - lastOwner > quietMs && now - lastAi > cooldownMs;
    })
    .slice(0, maxRooms);

  const posted: { room: string; name: string }[] = [];
  for (const room of due) {
    try {
      const t = await loadTranscript(room.id);
      const res = await chat({
        messages: [
          { role: "system", content: FOLLOWUP_SYSTEM },
          {
            role: "user",
            content: [
              `Class: ${room.name}`,
              "",
              ...(t.lines.length ? t.lines : ["(The class has not posted any messages yet.)"]),
            ].join("\n"),
          },
        ],
        purpose: "generate",
        temperature: 0.5,
      });
      const body = res.content.trim().slice(0, 1400);
      if (!body) continue;
      await postAiMessage(room.id, body, { title: "Class follow-up", aiKind: "followup" });
      posted.push({ room: room.id, name: room.name });
    } catch (err) {
      console.error(`[room-ai] follow-up failed for room ${room.id}:`, err);
    }
  }
  if (posted.length) {
    console.log(`[room-ai] posted ${posted.length} follow-up(s): ${posted.map((p) => p.name).join(", ")}`);
  }
  return posted;
}
