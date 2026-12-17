import { NextRequest } from "next/server";
import { handler, ok, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

/** Questions available to focus on inside a room (its exam/subject bank). */
export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const room = await queryOne<{ subject_id: string | null; exam_id: string | null; owner_id: string }>(
    `SELECT subject_id, exam_id, owner_id FROM study_rooms WHERE id = $1`,
    [id],
  );
  if (!room) throw new HttpError(404, "Room not found.", "not_found");

  const member = await queryOne(
    `SELECT 1 FROM room_participants WHERE room_id = $1 AND user_id = $2 AND status = 'active'`,
    [id, user.id],
  );
  const isOwner = room.owner_id === user.id;
  if (!member && !isOwner) throw new HttpError(403, "Join the room first.", "forbidden");

  const rows = await query<{ id: string; stem: string; subject_name: string; difficulty: string }>(
    `SELECT q.id, left(q.stem, 240) AS stem, s.name AS subject_name, q.difficulty
       FROM questions q
       JOIN subjects s ON s.id = q.subject_id
      WHERE q.is_active
        AND ($1::uuid IS NULL OR q.subject_id = $1)
        AND ($2::uuid IS NULL OR q.exam_id = $2)
      ORDER BY q.created_at DESC
      LIMIT 60`,
    [room.subject_id, room.exam_id],
  );

  return ok({ questions: rows });
});
