import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { roomCreateSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne, withTransaction } from "@/lib/db";
import { randomBytes } from "node:crypto";

export const runtime = "nodejs";

function roomCode(): string {
  // Unambiguous alphabet: no 0/O, 1/I/L, and no S/5, Z/2, B/8, G/6 —
  // every pair that gets misread when a code is shared by voice or screenshot.
  const alphabet = "ACDEFHJKMNPQRTUVWXY34679";
  const bytes = randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export const GET = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const scope = req.nextUrl.searchParams.get("scope") ?? "mine";

  if (scope === "public") {
    const rooms = await query<{
      id: string;
      name: string;
      code: string;
      subject_name: string | null;
      exam_name: string | null;
      participant_count: number;
      owner_name: string;
      created_at: Date;
    }>(
      `SELECT r.id, r.name, r.code, s.name AS subject_name, e.name AS exam_name,
              (SELECT count(*) FROM room_participants p WHERE p.room_id = r.id AND p.status = 'active') AS participant_count,
              pr.display_name AS owner_name, r.created_at
         FROM study_rooms r
         LEFT JOIN subjects s ON s.id = r.subject_id
         LEFT JOIN examinations e ON e.id = r.exam_id
         JOIN profiles pr ON pr.user_id = r.owner_id
        WHERE r.visibility = 'public' AND r.archived_at IS NULL
        ORDER BY participant_count DESC, r.created_at DESC
        LIMIT 30`,
    );
    return ok({ rooms });
  }

  const rooms = await query<{
    id: string;
    name: string;
    code: string;
    role: string;
    subject_name: string | null;
    exam_name: string | null;
    participant_count: number;
    unread: number;
    last_message_at: Date | null;
    last_message: string | null;
  }>(
    `SELECT r.id, r.name, r.code, p.role,
            s.name AS subject_name, e.name AS exam_name,
            (SELECT count(*) FROM room_participants x WHERE x.room_id = r.id AND x.status = 'active') AS participant_count,
            0 AS unread,
            (SELECT max(created_at) FROM room_messages m WHERE m.room_id = r.id) AS last_message_at,
            (SELECT body FROM room_messages m WHERE m.room_id = r.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
       FROM room_participants p
       JOIN study_rooms r ON r.id = p.room_id
       LEFT JOIN subjects s ON s.id = r.subject_id
       LEFT JOIN examinations e ON e.id = r.exam_id
      WHERE p.user_id = ?1 AND p.status = 'active' AND r.archived_at IS NULL
      ORDER BY last_message_at DESC NULLS LAST`,
    [user.id],
  );

  return ok({ rooms });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "rooms:create"), 10, 60_000))) return rateLimitResponse();

  const body = await readJson(req, roomCreateSchema);

  const room = await withTransaction(async (tx) => {
    // Guarantee a unique code
    let code = roomCode();
    for (let i = 0; i < 5; i++) {
      const clash = await tx.query(`SELECT 1 FROM study_rooms WHERE code = ?1`, [code]);
      if (clash.rows.length === 0) break;
      code = roomCode();
    }

    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO study_rooms (code, name, description, owner_id, exam_id, subject_id, visibility, max_participants)
       VALUES (?1,?2,?3,?4,?5,?6,?7,?8) RETURNING id`,
      [
        code,
        body.name,
        body.description ?? null,
        user.id,
        body.examId ?? null,
        body.subjectId ?? null,
        body.visibility,
        body.maxParticipants,
      ],
    );
    const roomId = rows[0].id;

    await tx.query(
      `INSERT INTO room_participants (room_id, user_id, role) VALUES (?1,?2,'owner')`,
      [roomId, user.id],
    );

    // Every room gets its own whiteboard document up front
    await tx.query(
      `INSERT INTO whiteboard_documents (room_id, created_by) VALUES (?1,?2) ON CONFLICT DO NOTHING`,
      [roomId, user.id],
    );

    await tx.query(
      `INSERT INTO room_messages (room_id, user_id, kind, body)
       VALUES (?1,?2,'system',?3)`,
      [roomId, user.id, `${user.displayName} created the room`],
    );

    return { id: roomId, code };
  });

  return created({ room });
});
