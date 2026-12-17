import { NextRequest } from "next/server";
import { z } from "zod";
import { handler, ok, created, readJson, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

const addSchema = z.object({
  questionId: z.string().uuid().optional(),
  /** Bulk: bookmark every question the student got wrong/low-confidence in a subject */
  subjectId: z.string().uuid().optional(),
  mode: z.enum(["single", "weak"]).default("single"),
  note: z.string().trim().max(500).optional(),
});

export const GET = handler(async () => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const rows = await query<{
    question_id: string;
    note: string | null;
    created_at: Date;
    stem: string;
    difficulty: string;
    subject_name: string;
    topic_name: string | null;
    exam_slug: string;
    correct_label: string | null;
    correct_text: string | null;
  }>(
    `SELECT b.question_id, b.note, b.created_at, q.stem, q.difficulty,
            s.name AS subject_name, t.name AS topic_name, e.slug AS exam_slug,
            (SELECT o.label FROM question_options o WHERE o.question_id = q.id AND o.is_correct LIMIT 1) AS correct_label,
            (SELECT o.text FROM question_options o WHERE o.question_id = q.id AND o.is_correct LIMIT 1) AS correct_text
       FROM bookmarks b
       JOIN questions q ON q.id = b.question_id
       JOIN subjects s ON s.id = q.subject_id
       JOIN examinations e ON e.id = q.exam_id
       LEFT JOIN topics t ON t.id = q.topic_id
      WHERE b.user_id = $1
      ORDER BY b.created_at DESC
      LIMIT 200`,
    [user.id],
  );
  return ok({ bookmarks: rows });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const body = await readJson(req, addSchema);

  if (body.mode === "weak") {
    if (!body.subjectId) throw new HttpError(400, "subjectId is required for weak-mode.");
    // Questions answered incorrectly more often than correctly, or never answered
    const rows = await query<{ id: string }>(
      `SELECT q.id
         FROM questions q
         LEFT JOIN (
           SELECT question_id,
                  count(*)::int AS attempts,
                  count(*) FILTER (WHERE is_correct)::int AS correct
             FROM question_attempts
            WHERE user_id = $1 AND subject_id = $2
            GROUP BY question_id
         ) qa ON qa.question_id = q.id
        WHERE q.subject_id = $2 AND q.is_active
          AND (COALESCE(qa.attempts, 0) = 0
               OR (qa.attempts >= 1 AND qa.correct::float / qa.attempts < 0.6))
        ORDER BY COALESCE(qa.attempts, 0) DESC, q.created_at
        LIMIT 25`,
      [user.id, body.subjectId],
    );
    await query(
      `INSERT INTO bookmarks (user_id, question_id)
       SELECT $1, id FROM unnest($2::uuid[]) AS id
       ON CONFLICT DO NOTHING`,
      [user.id, rows.map((r) => r.id)],
    );
    return created({ count: rows.length });
  }

  if (!body.questionId) throw new HttpError(400, "questionId is required.", "missing_param");
  const exists = await queryOne(`SELECT 1 FROM questions WHERE id = $1 AND is_active`, [body.questionId]);
  if (!exists) throw new HttpError(404, "Question not found.", "not_found");

  await query(
    `INSERT INTO bookmarks (user_id, question_id, note) VALUES ($1,$2,$3)
     ON CONFLICT DO NOTHING`,
    [user.id, body.questionId, body.note ?? null],
  );
  return created({ ok: true });
});

export const DELETE = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const questionId = req.nextUrl.searchParams.get("questionId");
  if (!questionId) throw new HttpError(400, "questionId is required.");
  await query(`DELETE FROM bookmarks WHERE user_id = $1 AND question_id = $2`, [user.id, questionId]);
  return ok({ ok: true });
});
