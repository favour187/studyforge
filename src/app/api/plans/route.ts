import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  goalMinutes: z.number().int().min(0).max(100_000).optional(),
  examId: z.string().uuid().optional(),
});

/** Current plan + its tasks, plus focus-session history. */
export const GET = handler(async () => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const plan = await queryOne<{
    id: string;
    name: string;
    start_date: Date;
    end_date: Date | null;
    goal_minutes: number;
    status: string;
  }>(
    `SELECT id, title AS name, start_date, end_date, goal_minutes, status
       FROM study_plans
      WHERE user_id = ?1 AND status = 'active'
      ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );

  const tasks = plan
    ? await query<{
        id: string;
        title: string;
        kind: string;
        scheduled_for: string;
        scheduled_time: string | null;
        minutes: number;
        completed: boolean;
        completed_at: Date | null;
        subject_id: string | null;
        topic_id: string | null;
        exam_id: string | null;
        subject_name: string | null;
        subject_colour: string | null;
      }>(
        `SELECT t.id, t.title, t.kind, strftime('%Y-%m-%d', t.scheduled_date) AS scheduled_for,
                strftime('%H:%M', t.start_time) AS scheduled_time, t.duration_minutes AS minutes,
                (t.status = 'done') AS completed, t.completed_at,
                t.subject_id, t.topic_id, t.exam_id,
                s.name AS subject_name, s.colour AS subject_colour
           FROM plan_tasks t
           LEFT JOIN subjects s ON s.id = t.subject_id
          WHERE t.plan_id = ?1
          ORDER BY t.scheduled_date, COALESCE(t.start_time,'00:00'), t.created_at`,
        [plan.id],
      )
    : [];

  const sessions = await query<{
    id: string;
    started_at: Date;
    ended_at: Date | null;
    seconds: number;
    kind: string;
    label: string | null;
  }>(
    `SELECT id, started_at, ended_at,
            CAST(strftime('%s', COALESCE(ended_at, datetime('now'))) - strftime('%s', started_at) AS INTEGER) AS seconds,
            kind, notes AS label
       FROM study_sessions
      WHERE user_id = ?1 AND ended_at IS NOT NULL
      ORDER BY started_at DESC
      LIMIT 30`,
    [user.id],
  );

  return ok({ plan: plan ?? null, tasks, sessions });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "plans"), 5, 60_000))) return rateLimitResponse();

  const body = await readJson(req, createSchema);

  // Only one active plan at a time
  await query(
    `UPDATE study_plans SET status = 'archived' WHERE user_id = ?1 AND status = 'active'`,
    [user.id],
  );

  // end_date is NOT NULL in the schema — default to a 12-week block
  const endDate =
    body.endDate ??
    new Date(new Date(body.startDate).getTime() + 84 * 86_400_000).toISOString().slice(0, 10);

  const row = await queryOne<{ id: string }>(
    `INSERT INTO study_plans (user_id, title, start_date, end_date, goal_minutes, exam_id, status)
     VALUES (?1,?2,?3,?4,?5,?6,'active') RETURNING id`,
    [user.id, body.name, body.startDate, endDate, body.goalMinutes ?? 1200, body.examId ?? null],
  );
  if (!row) throw new HttpError(500, "Could not create the plan.");
  return created({ planId: row.id });
});
