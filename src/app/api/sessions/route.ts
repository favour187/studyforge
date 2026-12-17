import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError } from "@/lib/api";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

const startSchema = z.object({
  label: z.string().max(200).optional(),
  kind: z.enum(["focus", "revision", "mock"]).default("focus"),
});

const stopSchema = z.object({
  sessionId: z.string().uuid(),
});

/** Start a focus/pomodoro session. */
export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const body = await readJson(req, startSchema);

  // Close any session still open
  await query(`UPDATE study_sessions SET ended_at = datetime('now') WHERE user_id = ?1 AND ended_at IS NULL`, [user.id]);

  const row = await queryOne<{ id: string }>(
    `INSERT INTO study_sessions (user_id, notes, kind, started_at)
     VALUES (?1,?2,?3,datetime('now')) RETURNING id`,
    [user.id, body.label ?? null, body.kind],
  );
  if (!row) throw new HttpError(500, "Could not start the session.");
  return created({ sessionId: row.id });
});

/** Stop the running session. */
export const PATCH = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const body = await readJson(req, stopSchema);

  const row = await queryOne<{ seconds: number }>(
    `UPDATE study_sessions
        SET ended_at = datetime('now')
      WHERE id = ?1 AND user_id = ?2 AND ended_at IS NULL
      RETURNING (strftime('%s', datetime('now')) - strftime('%s', started_at)) AS seconds`,
    [body.sessionId, user.id],
  );
  if (!row) throw new HttpError(404, "Session not found or already closed.", "not_found");

  const minutes = Math.max(1, Math.round(row.seconds / 60));
  await query(
    `UPDATE profiles SET focus_minutes = focus_minutes + ?2, experience = experience + ?2
      WHERE user_id = ?1`,
    [user.id, minutes],
  );

  return ok({ seconds: row.seconds, minutes });
});
