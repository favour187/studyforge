import { NextRequest } from "next/server";
import { handler, ok, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

/** A single question WITH its answer — only for signed-in users during review/tutoring. */
export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  // Reject malformed ids before they reach Postgres (invalid uuid → 500)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new HttpError(404, "Question not found.", "not_found");
  }

  const q = await queryOne<{
    id: string;
    stem: string;
    explanation: string | null;
    hint: string | null;
    difficulty: string;
    subject_name: string;
    topic_name: string | null;
    year: number | null;
    source: string | null;
  }>(
    `SELECT q.id, q.stem, q.explanation, q.hint, q.difficulty,
            s.name AS subject_name, t.name AS topic_name, q.year, q.source
       FROM questions q
       JOIN subjects s ON s.id = q.subject_id
       LEFT JOIN topics t ON t.id = q.topic_id
      WHERE q.id = ?1 AND q.is_active`,
    [id],
  );
  if (!q) throw new HttpError(404, "Question not found.", "not_found");

  const options = await query<{ id: string; label: string; text: string; is_correct: boolean }>(
    `SELECT id, label, text, is_correct FROM question_options WHERE question_id = ?1 ORDER BY position`,
    [id],
  );

  return ok({
    question: {
      id: q.id,
      stem: q.stem,
      explanation: q.explanation,
      hint: q.hint,
      difficulty: q.difficulty,
      subjectName: q.subject_name,
      topicName: q.topic_name,
      year: q.year,
      source: q.source,
      options: options.map((o) => ({
        id: o.id,
        label: o.label,
        text: o.text,
        isCorrect: o.is_correct,
      })),
    },
  });
});
