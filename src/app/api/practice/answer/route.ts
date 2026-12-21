import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { practiceAnswerSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { queryOne, execute } from "@/lib/db";

/**
 * Answer one AI-practice question: instant tutor-style feedback (correct
 * option + explanation). Idempotent — re-answering returns the stored
 * verdict without double-counting. The set auto-completes on the last
 * answer.
 */
export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, `ai-answer:${user.id}`), 120, 60_000))) {
    return rateLimitResponse(60_000);
  }
  const body = await readJson(req, practiceAnswerSchema);

  const question = await queryOne<{
    id: string;
    set_id: string;
    correct_label: string;
    explanation: string | null;
    answered_label: string | null;
    is_correct: number | null;
  }>(
    `SELECT id, set_id, correct_label, explanation, answered_label, is_correct
       FROM ai_practice_questions WHERE id = ?1`,
    [body.questionId],
  );
  if (!question) throw new HttpError(404, "Question not found.", "not_found");

  const set = await queryOne<{ id: string; user_id: string; total: number; answered: number }>(
    `SELECT id, user_id, total, answered FROM ai_practice_sets WHERE id = ?1`,
    [question.set_id],
  );
  if (!set || set.user_id !== user.id) throw new HttpError(404, "Question not found.", "not_found");

  if (question.answered_label) {
    return ok({
      // revive() hands booleans back for is_* columns — compare as boolean.
      isCorrect: Boolean(question.is_correct),
      correctLabel: question.correct_label,
      explanation: question.explanation,
      answered: set.answered,
      total: set.total,
      setCompleted: set.answered >= set.total,
    });
  }

  const isCorrect = body.label === question.correct_label;
  await execute(
    `UPDATE ai_practice_questions SET answered_label = ?1, is_correct = ?2, answered_at = datetime('now') WHERE id = ?3`,
    [body.label, isCorrect ? 1 : 0, question.id],
  );
  const updated = await queryOne<{ answered: number; correct: number; total: number }>(
    `UPDATE ai_practice_sets SET answered = answered + 1, correct = correct + ?1
      WHERE id = ?2 RETURNING answered, correct, total`,
    [isCorrect ? 1 : 0, set.id],
  );
  const answered = updated?.answered ?? set.answered + 1;
  if (updated && answered >= updated.total) {
    await execute(`UPDATE ai_practice_sets SET status = 'completed' WHERE id = ?1 AND status = 'active'`, [set.id]);
  }

  return ok({
    isCorrect,
    correctLabel: question.correct_label,
    explanation: question.explanation,
    answered,
    total: updated?.total ?? set.total,
    setCompleted: updated ? answered >= updated.total : false,
  });
});
