import { NextRequest } from "next/server";
import { handler, ok, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne, execute } from "@/lib/db";
import { continuePracticeSet } from "@/lib/ai-questions";

/**
 * Load one of MY practice sets for the runner. Correct answers and
 * explanations are stripped until each question is answered — but a
 * question already answered reveals its verdict so a mid-set reload
 * resumes correctly.
 */
export const runtime = "nodejs";

export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  let set = await queryOne<{
    id: string;
    year: number | null;
    total: number;
    answered: number;
    correct: number;
    status: string;
    created_at: Date;
    exam_name: string;
    subject_name: string;
    have: number;
  }>(
    `SELECT s.id, s.year, s.total, s.answered, s.correct, s.status, s.created_at,
            e.name AS exam_name, sub.name AS subject_name,
            (SELECT COUNT(*) FROM ai_practice_questions q WHERE q.set_id = s.id) AS have
       FROM ai_practice_sets s
       LEFT JOIN examinations e ON e.id = s.exam_id
       LEFT JOIN subjects sub ON sub.id = s.subject_id
      WHERE s.id = ?1 AND s.user_id = ?2`,
    [id, user.id],
  );
  if (!set) throw new HttpError(404, "Practice set not found.", "not_found");

  // The runner polls this endpoint while the paper is still being written —
  // and each poll DRIVES the writer one batch forward (the student's browser
  // is the engine, so nothing is lost if a worker evicts mid-generation).
  // A short lease stops two open tabs double-writing the same batch.
  // "Still writing" is derived: an active set with fewer questions than
  // its total.
  if (set.status === "active" && set.have < set.total) {
    const leaseUntil = new Date(Date.now() + 75_000).toISOString();
    const now = new Date().toISOString();
    const lease = await queryOne<{ id: string }>(
      `UPDATE ai_practice_sets SET writing_lease = ?2
        WHERE id = ?1 AND status = 'active' AND (writing_lease IS NULL OR writing_lease < ?3)
        RETURNING id`,
      [id, leaseUntil, now],
    );
    if (lease) {
      try {
        await continuePracticeSet(id);
      } catch (err) {
        console.error("[ai-practice] continuation failed:", err);
        await execute(`UPDATE ai_practice_sets SET writing_attempts = writing_attempts + 1, writing_lease = NULL WHERE id = ?1`, [id]);
      }
      set = await queryOne<{
        id: string;
        year: number | null;
        total: number;
        answered: number;
        correct: number;
        status: string;
        created_at: Date;
        exam_name: string;
        subject_name: string;
        have: number;
      }>(
        `SELECT s.id, s.year, s.total, s.answered, s.correct, s.status, s.created_at,
                e.name AS exam_name, sub.name AS subject_name,
                (SELECT COUNT(*) FROM ai_practice_questions q WHERE q.set_id = s.id) AS have
           FROM ai_practice_sets s
           LEFT JOIN examinations e ON e.id = s.exam_id
           LEFT JOIN subjects sub ON sub.id = s.subject_id
          WHERE s.id = ?1 AND s.user_id = ?2`,
        [id, user.id],
      );
      if (!set) throw new HttpError(404, "Practice set not found.", "not_found");
    }
  }

  const questions = await query<{
    id: string;
    position: number;
    stem: string;
    options: { label: string; text: string }[];
    answered_label: string | null;
    is_correct: number | null;
    correct_label: string;
    explanation: string | null;
  }>(
    `SELECT id, position, stem, options, answered_label, is_correct, correct_label, explanation
       FROM ai_practice_questions WHERE set_id = ?1 ORDER BY position`,
    [id],
  );


  return ok({
    set: {
      id: set.id,
      examName: set.exam_name ?? "Exam",
      subjectName: set.subject_name ?? "Subject",
      year: set.year,
      total: set.total,
      answered: set.answered,
      correct: set.correct,
      status: set.status,
      createdAt: set.created_at instanceof Date ? set.created_at.toISOString() : String(set.created_at),
    },
    questions: questions.map((q) => ({
      id: q.id,
      position: q.position,
      stem: q.stem,
      options: q.options,
      answeredLabel: q.answered_label,
      correctLabel: q.answered_label ? q.correct_label : null,
      isCorrect: q.answered_label ? Boolean(q.is_correct) : null,
      explanation: q.answered_label ? q.explanation : null,
    })),
  });
});
