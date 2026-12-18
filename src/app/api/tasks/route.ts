import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { taskCreateSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "tasks"), 60, 60_000))) return rateLimitResponse();

  const body = await readJson(req, taskCreateSchema);

  const plan = await queryOne<{ id: string }>(
    `SELECT id FROM study_plans WHERE user_id = ?1 AND status = 'active'
      ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );
  if (!plan) throw new HttpError(409, "Create a study plan first.", "no_plan");

  const row = await queryOne<{ id: string }>(
    `INSERT INTO plan_tasks (plan_id, user_id, title, kind, scheduled_date, start_time, duration_minutes, subject_id, topic_id, exam_id, notes, status)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'planned') RETURNING id`,
    [
      plan.id,
      user.id,
      body.title,
      body.kind,
      body.scheduledFor,
      body.scheduledTime ?? null,
      body.minutes ?? 30,
      body.subjectId ?? null,
      body.topicId ?? null,
      body.examId ?? null,
      body.notes ?? null,
    ],
  );
  if (!row) throw new HttpError(500, "Could not add the task.");
  return created({ taskId: row.id });
});
