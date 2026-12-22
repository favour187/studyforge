import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { z } from "zod";
import { queryOne, execute } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { startClass } from "@/lib/class-scheduler";

export const runtime = "nodejs";
export const maxDuration = 60;

const schema = z.object({ roomId: z.string().uuid() });

/**
 * Replay an ENDED class on demand. Any signed-in student in the room can
 * restart the recorded lesson — the AI teacher teaches it again, live:
 * speaking every segment and writing the board as it goes.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in to replay a class.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, `class-replay:${user.id}`), 4, 600_000))) {
    return rateLimitResponse(600_000);
  }
  const body = await readJson(req, schema);
  const c = await queryOne<{ id: string }>(
    `SELECT id FROM ai_classes WHERE room_id = ?1 AND status = 'ended'
      ORDER BY starts_at DESC LIMIT 1`,
    [body.roomId],
  );
  if (!c) throw new HttpError(404, "No ended class in this room to replay.", "not_found");
  // startClass only accepts scheduled classes — reset, then push the lesson
  // into the room's Durable Object.
  await execute(`UPDATE ai_classes SET status = 'scheduled' WHERE id = ?1`, [c.id]);
  const started = await startClass(c.id);
  if (!started) {
    throw new HttpError(503, "The lesson could not be started just now — try again.", "replay_failed");
  }
  return ok({ started: true });
});
