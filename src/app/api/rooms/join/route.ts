import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { roomJoinSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { failoverWindowActive, neonRoomByCode, neonRoomById } from "@/lib/failover";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "rooms:join"), 30, 60_000))) return rateLimitResponse();

  const body = await readJson(req, roomJoinSchema);

  let room = null as null | { id: string; name: string };
  if (body.roomId) {
    room = await queryOne<{ id: string; name: string }>(
      `SELECT id, name FROM study_rooms WHERE id = ?1 AND archived_at IS NULL`,
      [body.roomId],
    );
  } else if (body.code) {
    room = await queryOne<{ id: string; name: string }>(
      `SELECT id, name FROM study_rooms WHERE upper(code) = upper(?1) AND archived_at IS NULL`,
      [body.code.trim()],
    );
  }
  if (!room && (await failoverWindowActive()) && (body.roomId || body.code)) {
    // Room created during a D1 quota outage — it lives in the Neon mirror.
    const neonRoom = body.roomId ? await neonRoomById(body.roomId) : await neonRoomByCode(body.code ?? "");
    if (neonRoom && !neonRoom.archived_at) room = { id: String(neonRoom.id), name: String(neonRoom.name) };
  }
  if (!room) {
    throw new HttpError(
      404,
      "No room found with that code. Double-check it — some characters look alike (like S and 5).",
      "room_not_found",
    );
  }

  const existing = await queryOne<{ status: string }>(
    `SELECT status FROM room_participants WHERE room_id = ?1 AND user_id = ?2`,
    [room.id, user.id],
  );

  if (existing?.status === "banned") {
    throw new HttpError(403, "You are not allowed in this room.", "banned");
  }

  const meta = await queryOne<{ max_participants: number; require_approval: boolean; visibility: string; owner_id: string }>(
    `SELECT max_participants, require_approval, visibility, owner_id FROM study_rooms WHERE id = ?1`,
    [room.id],
  );

  const activeCount = await queryOne<{ c: number }>(
    `SELECT count(*) AS c FROM room_participants WHERE room_id = ?1 AND status = 'active'`,
    [room.id],
  );

  const alreadyActive = existing?.status === "active";
  if (!alreadyActive) {
    const wouldExceed =
      (activeCount?.c ?? 0) >= (meta?.max_participants ?? 8) && !meta?.require_approval;
    if (wouldExceed) {
      throw new HttpError(409, "This room is full.", "room_full");
    }

    // Public rooms are open to look at, but a joiner has to be invited to
    // draw — otherwise anyone landing on the room could scribble on the board.
    // Private rooms already vetted the joiner: they were given the 6-digit code.
    const writeAccess =
      meta?.owner_id === user.id || meta?.visibility !== "public" ? "granted" : "none";

    await query(
      `INSERT INTO room_participants (room_id, user_id, role, status, write_access)
       VALUES (?1,?2,'participant',?3,?4)
       ON CONFLICT (room_id, user_id) DO UPDATE SET status = ?3, left_at = NULL`,
      [room.id, user.id, meta?.require_approval ? "pending" : "active", writeAccess],
    );
    await query(
      `INSERT INTO room_messages (room_id, user_id, kind, body)
       VALUES (?1,?2,'system',?3)`,
      [room.id, user.id, `${user.displayName} joined the room`],
    );
  }

  return ok({
    roomId: room.id,
    name: room.name,
    pending: Boolean(meta?.require_approval && !alreadyActive),
  });
});
