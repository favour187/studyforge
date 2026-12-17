import { NextRequest } from "next/server";
import { handler, ok, HttpError, readJson } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { z as zod } from "zod";

export const runtime = "nodejs";

const updateSchema = zod.object({
  name: zod.string().trim().min(3).max(80).optional(),
  description: zod.string().trim().max(300).nullable().optional(),
  archived: zod.boolean().optional(),
});

export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const room = await queryOne<{
    id: string;
    name: string;
    code: string;
    description: string | null;
    visibility: string;
    owner_id: string;
    archived_at: Date | null;
    subject_name: string | null;
    exam_name: string | null;
    owner_name: string;
  }>(
    `SELECT r.id, r.name, r.code, r.description, r.visibility, r.owner_id, r.archived_at,
            s.name AS subject_name, e.name AS exam_name, pr.display_name AS owner_name
       FROM study_rooms r
       LEFT JOIN subjects s ON s.id = r.subject_id
       LEFT JOIN examinations e ON e.id = r.exam_id
       JOIN profiles pr ON pr.user_id = r.owner_id
      WHERE r.id = ?1`,
    [id],
  );
  if (!room) throw new HttpError(404, "Room not found.", "not_found");

  const membership = await queryOne<{ role: string; status: string }>(
    `SELECT role, status FROM room_participants WHERE room_id = ?1 AND user_id = ?2`,
    [id, user.id],
  );

  const canView =
    membership?.status === "active" || room.visibility === "public" || room.owner_id === user.id;
  if (!canView) throw new HttpError(403, "Join this room to view it.", "forbidden");

  return ok({ room, membership });
});

export const PATCH = handler(async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const membership = await queryOne<{ role: string; status: string }>(
    `SELECT role, status FROM room_participants WHERE room_id = ?1 AND user_id = ?2`,
    [id, user.id],
  );
  const room = await queryOne<{ owner_id: string }>(`SELECT owner_id FROM study_rooms WHERE id = ?1`, [id]);
  if (!room) throw new HttpError(404, "Room not found.", "not_found");

  const isOwner = room.owner_id === user.id;
  const isMod = membership?.role === "moderator" && membership?.status === "active";
  if (!isOwner && !isMod) throw new HttpError(403, "Only the host can do that.", "forbidden");

  const body = await readJson(req, updateSchema);

  await query(
    `UPDATE study_rooms
        SET name = COALESCE(?2, name),
            description = CASE WHEN ?4 THEN ?3 ELSE description END,
            archived_at = CASE WHEN ?4 THEN datetime('now') ELSE archived_at END,
            updated_at = datetime('now')
      WHERE id = ?1`,
    [id, body.name ?? null, body.description ?? null, Boolean(body.archived)],
  );

  if (body.archived) {
    await query(
      `INSERT INTO room_messages (room_id, user_id, kind, body) VALUES (?1,?2,'system','Room archived by host')`,
      [id, user.id],
    );
  }

  return ok({ ok: true });
});

export const DELETE = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const room = await queryOne<{ owner_id: string }>(`SELECT owner_id FROM study_rooms WHERE id = ?1`, [id]);
  if (!room) throw new HttpError(404, "Room not found.", "not_found");
  if (room.owner_id !== user.id) throw new HttpError(403, "Only the host can delete a room.", "forbidden");

  await query(`DELETE FROM study_rooms WHERE id = ?1`, [id]);
  return ok({ ok: true });
});
