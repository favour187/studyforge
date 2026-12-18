import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { attemptStartSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { startAttempt } from "@/lib/attempts";
import { query } from "@/lib/db";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest) => {
  if (!(await rateLimit(clientKey(req, "attempts"), 30, 60_000))) return rateLimitResponse();
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in to start a practice session.", "unauthenticated");

  const input = await readJson(req, attemptStartSchema);
  const { attemptId, total } = await startAttempt(user.id, input);
  return created({ attemptId, total });
});

export const GET = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const status = req.nextUrl.searchParams.get("status");
  const params: unknown[] = [user.id];
  let where = `a.user_id = ?1`;
  if (status === "in_progress" || status === "submitted") {
    params.push(status);
    where += ` AND a.status = $${params.length}`;
  }

  const attempts = await query<{
    id: string;
    exam_name: string;
    exam_slug: string;
    mode: string;
    status: string;
    total_questions: number;
    answered_count: number;
    correct_count: number;
    score_percent: number | null;
    started_at: Date;
    submitted_at: Date | null;
    time_used_seconds: number | null;
  }>(
    `SELECT a.id, e.name AS exam_name, e.slug AS exam_slug, a.mode, a.status,
            a.total_questions, a.answered_count, a.correct_count, a.score_percent,
            a.started_at, a.submitted_at, a.time_used_seconds
       FROM exam_attempts a
       JOIN examinations e ON e.id = a.exam_id
      WHERE ${where}
      ORDER BY a.started_at DESC
      LIMIT 50`,
    params,
  );

  return ok({ attempts });
});
