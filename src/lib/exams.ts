/** Examination catalogue queries. */
import { withCatalogFallback, snap } from "@/lib/catalog-fallback";
import { query, queryOne } from "./db";

export type ExamRow = {
  id: string;
  slug: string;
  name: string;
  board: string;
  description: string | null;
  duration_minutes: number;
  default_question_count: number;
  passing_score: number;
  colour: string;
  position: number;
  question_count?: number;
};

export type SubjectRow = {
  id: string;
  exam_id: string;
  slug: string;
  name: string;
  code: string | null;
  colour: string;
  position: number;
  is_compulsory: boolean;
  question_count?: number;
  topic_count?: number;
  answered_count?: number;
  correct_count?: number;
  exam_slug?: string;
};

export type TopicRow = {
  id: string;
  subject_id: string;
  slug: string;
  name: string;
  description: string | null;
  position: number;
  question_count: number;
  answered_count: number;
  correct_count: number;
};

export async function listExams(): Promise<ExamRow[]> {
  return withCatalogFallback(
    () => query<ExamRow>(
      `SELECT e.*,
            (SELECT count(*) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS question_count
       FROM examinations e
      WHERE e.is_active
      ORDER BY e.position, e.name`,
    ),
    () => snap.exams() as unknown as ExamRow[],
  );
}

export async function getExamBySlug(slug: string): Promise<ExamRow | null> {
  return withCatalogFallback(
    () => queryOne<ExamRow>(
      `SELECT e.*,
            (SELECT count(*) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS question_count
       FROM examinations e
      WHERE e.slug = ?1 AND e.is_active`,
      [slug],
    ),
    () => snap.examBySlug(slug) as unknown as ExamRow | null,
    { emptyIsMiss: true },
  );
}

export async function listSubjects(examId: string, userId?: string): Promise<SubjectRow[]> {
  let rows: SubjectRow[];
  try {
    rows = await query<SubjectRow>(
      `SELECT s.*,
            (SELECT count(*) FROM questions q WHERE q.subject_id = s.id AND q.is_active) AS question_count,
            (SELECT count(*) FROM topics t WHERE t.subject_id = s.id) AS topic_count
       FROM subjects s
      WHERE s.exam_id = ?1
      ORDER BY s.position, s.name`,
      [examId],
    );
  } catch (err) {
    console.error("[catalog] subjects read unavailable — snapshot:", err);
    // Outage: serve the catalog; personal progress returns another time.
    return snap.subjects(examId) as unknown as SubjectRow[];
  }
  if (!userId) return rows;

  // Per-subject progress for the signed-in student
  const progress = await query<{ subject_id: string; answered: number; correct: number }>(
    `SELECT qa.subject_id,
            count(*) AS answered,
            count(*) FILTER (WHERE qa.is_correct = 1) AS correct
       FROM question_attempts qa
      WHERE qa.user_id = ?1
        AND qa.subject_id IN (SELECT id FROM subjects WHERE exam_id = ?2)
      GROUP BY qa.subject_id`,
    [userId, examId],
  );
  const bySubject = new Map(progress.map((p) => [p.subject_id, p]));
  return rows.map((r) => {
    const p = bySubject.get(r.id);
    return { ...r, answered_count: p?.answered, correct_count: p?.correct } as SubjectRow;
  });
}

export async function listTopics(subjectId: string, userId?: string): Promise<TopicRow[]> {
  let rows: TopicRow[];
  try {
    rows = await query<TopicRow>(
      `SELECT t.*,
            (SELECT count(*) FROM questions q WHERE q.topic_id = t.id AND q.is_active) AS question_count
       FROM topics t
      WHERE t.subject_id = ?1
      ORDER BY t.position, t.name`,
      [subjectId],
    );
  } catch (err) {
    console.error("[catalog] topics read unavailable — snapshot:", err);
    return snap.topics(subjectId) as unknown as TopicRow[];
  }
  if (!userId) return rows;

  const progress = await query<{ topic_id: string; answered: number; correct: number }>(
    `SELECT qa.topic_id,
            count(*) AS answered,
            count(*) FILTER (WHERE qa.is_correct = 1) AS correct
       FROM question_attempts qa
      WHERE qa.user_id = ?1 AND qa.subject_id = ?2 AND qa.topic_id IS NOT NULL
      GROUP BY qa.topic_id`,
    [userId, subjectId],
  );
  const byTopic = new Map(progress.map((p) => [p.topic_id, p]));
  return rows.map((t) => {
    const p = byTopic.get(t.id);
    return { ...t, answered_count: p?.answered ?? 0, correct_count: p?.correct ?? 0 };
  });
}

export async function listSubjectOptions(examId?: string): Promise<SubjectRow[]> {
  return withCatalogFallback(
    () =>
      examId
        ? query<SubjectRow>(
            `SELECT s.*, e.slug AS exam_slug FROM subjects s JOIN examinations e ON e.id = s.exam_id
              WHERE s.exam_id = ?1 ORDER BY s.position`,
            [examId],
          )
        : query<SubjectRow>(
            `SELECT s.*, e.slug AS exam_slug FROM subjects s JOIN examinations e ON e.id = s.exam_id
              ORDER BY e.position, s.position`,
          ),
    () => snap.subjects(examId) as unknown as SubjectRow[],
  );
}
