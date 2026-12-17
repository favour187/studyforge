import { NextRequest } from "next/server";
import { handler, ok, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { loadAttemptQuestions, loadResult, loadReview, type AttemptRow } from "@/lib/attempts";

export const runtime = "nodejs";

/**
 * GET /api/attempts/:id
 *  - in_progress → questions (no answers), deadline, saved selections
 *  - submitted   → full result + per-question review
 */
export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const attempt = await queryOne<AttemptRow>(
    `SELECT * FROM exam_attempts WHERE id = ?1 AND user_id = ?2`,
    [id, user.id],
  );
  if (!attempt) throw new HttpError(404, "Attempt not found.", "not_found");

  const exam = await queryOne<{ name: string; slug: string; duration_minutes: number }>(
    `SELECT name, slug, duration_minutes FROM examinations WHERE id = ?1`,
    [attempt.exam_id],
  );

  if (attempt.status === "submitted") {
    const [result, review] = await Promise.all([
      loadResult(user.id, id),
      loadReview(user.id, id),
    ]);
    return ok({ attempt: publicAttempt(attempt), exam, result, review });
  }

  const questions = await loadAttemptQuestions(attempt);
  const answers = await query<{ question_id: string; option_id: string | null }>(
    `SELECT question_id, option_id FROM attempt_answers
      WHERE attempt_id = ?1 AND option_id IS NOT NULL`,
    [id],
  );

  // Auto-expire: if the deadline passed while the client was away, submit now
  if (attempt.deadline_at && attempt.deadline_at.getTime() < Date.now()) {
    const { submitAttempt } = await import("@/lib/attempts");
    const result = await submitAttempt(user.id, id, { timedOut: true });
    const review = await loadReview(user.id, id);
    const fresh = await queryOne<AttemptRow>(`SELECT * FROM exam_attempts WHERE id = ?1`, [id]);
    return ok({ attempt: publicAttempt(fresh!), exam, result, review, expired: true });
  }

  const remainingSeconds = attempt.deadline_at
    ? Math.max(0, Math.round((attempt.deadline_at.getTime() - Date.now()) / 1000))
    : null;

  return ok({
    attempt: publicAttempt(attempt),
    exam,
    questions,
    answers,
    remainingSeconds,
  });
});

function publicAttempt(a: AttemptRow) {
  return {
    id: a.id,
    mode: a.mode,
    status: a.status,
    totalQuestions: a.total_questions,
    answeredCount: a.answered_count,
    startedAt: a.started_at,
    deadlineAt: a.deadline_at,
    title: a.settings.title ?? null,
    subjects: a.settings.subjects ?? [],
  };
}
