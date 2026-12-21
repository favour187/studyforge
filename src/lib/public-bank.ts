/**
 * Read-only views of the question bank for PUBLIC (logged-out) pages.
 *
 * Only questions imported from MIT-licensed sources (exam-prep-ng,
 * exampadi) are ever rendered on public pages — the studyhubv2 and ALOC
 * imports carry no licence, so they stay behind the login. Counts and
 * years always come live from the database: nothing here is hard-coded
 * marketing fiction.
 */
import { query } from "@/lib/db";

const PUBLIC_SOURCES = ["exam-prep-ng", "exampadi"];

export type PublicExam = {
  id: string;
  slug: string;
  name: string;
  question_count: number;
  subject_count: number;
  first_year: number | null;
  last_year: number | null;
};

export type PublicSubject = {
  id: string;
  slug: string;
  name: string;
  question_count: number;
  first_year: number | null;
  last_year: number | null;
};

export type PublicQuestion = {
  id: string;
  stem: string;
  explanation: string | null;
  year: number | null;
  subject_name: string;
  options: { label: string; text: string; is_correct: boolean }[];
};

export async function listPublicExams(): Promise<PublicExam[]> {
  return query<PublicExam>(
    `SELECT e.id, e.slug, e.name,
            (SELECT count(*) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS question_count,
            (SELECT count(DISTINCT q.subject_id) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS subject_count,
            (SELECT min(q.year) FROM questions q WHERE q.exam_id = e.id AND q.is_active AND q.year IS NOT NULL) AS first_year,
            (SELECT max(q.year) FROM questions q WHERE q.exam_id = e.id AND q.is_active AND q.year IS NOT NULL) AS last_year
       FROM examinations e
      WHERE e.is_active
      ORDER BY e.position`,
  );
}

export async function getPublicExam(slug: string): Promise<PublicExam | null> {
  const rows = await query<PublicExam>(
    `SELECT e.id, e.slug, e.name,
            (SELECT count(*) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS question_count,
            (SELECT count(DISTINCT q.subject_id) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS subject_count,
            (SELECT min(q.year) FROM questions q WHERE q.exam_id = e.id AND q.is_active AND q.year IS NOT NULL) AS first_year,
            (SELECT max(q.year) FROM questions q WHERE q.exam_id = e.id AND q.is_active AND q.year IS NOT NULL) AS last_year
       FROM examinations e
      WHERE e.is_active AND e.slug = ?1`,
    [slug],
  );
  return rows[0] ?? null;
}

export async function listPublicSubjects(examId: string, limit = 60): Promise<PublicSubject[]> {
  return query<PublicSubject>(
    `SELECT s.id, s.slug, s.name,
            (SELECT count(*) FROM questions q WHERE q.subject_id = s.id AND q.is_active) AS question_count,
            (SELECT min(q.year) FROM questions q WHERE q.subject_id = s.id AND q.is_active AND q.year IS NOT NULL) AS first_year,
            (SELECT max(q.year) FROM questions q WHERE q.subject_id = s.id AND q.is_active AND q.year IS NOT NULL) AS last_year
       FROM subjects s
      WHERE s.exam_id = ?1
      ORDER BY question_count DESC, s.name ASC
      LIMIT ?2`,
    [examId, limit],
  );
}

export async function getPublicSubject(
  examId: string,
  subjectSlug: string,
): Promise<PublicSubject | null> {
  const rows = await query<PublicSubject>(
    `SELECT s.id, s.slug, s.name,
            (SELECT count(*) FROM questions q WHERE q.subject_id = s.id AND q.is_active) AS question_count,
            (SELECT min(q.year) FROM questions q WHERE q.subject_id = s.id AND q.is_active AND q.year IS NOT NULL) AS first_year,
            (SELECT max(q.year) FROM questions q WHERE q.subject_id = s.id AND q.is_active AND q.year IS NOT NULL) AS last_year
       FROM subjects s
      WHERE s.exam_id = ?1 AND s.slug = ?2`,
    [examId, subjectSlug],
  );
  return rows[0] ?? null;
}

/** A few real, explained questions (MIT sources only) for public pages. */
export async function samplePublicQuestions(
  where: { examId?: string; subjectId?: string },
  limit = 3,
): Promise<PublicQuestion[]> {
  const filter =
    where.subjectId ? `q.subject_id = ?1` : where.examId ? `q.exam_id = ?1` : `1=0`;
  const param = where.subjectId ?? where.examId ?? "";
  const rows = await query<{
    id: string;
    stem: string;
    explanation: string | null;
    year: number | null;
    subject_name: string;
  }>(
    `SELECT q.id, q.stem, q.explanation, q.year, s.name AS subject_name
       FROM questions q JOIN subjects s ON s.id = q.subject_id
      WHERE ${filter} AND q.is_active
        AND q.source IN ('exam-prep-ng','exampadi')
        AND q.explanation IS NOT NULL AND length(q.explanation) > 40
        AND (SELECT count(*) FROM question_options o WHERE o.question_id = q.id) BETWEEN 4 AND 5
      ORDER BY q.year DESC, q.id
      LIMIT ?2`,
    [param, limit],
  );
  const out: PublicQuestion[] = [];
  for (const r of rows) {
    const options = await query<{ label: string; text: string; is_correct: boolean }>(
      `SELECT label, text, is_correct FROM question_options WHERE question_id = ?1 ORDER BY position`,
      [r.id],
    );
    if (options.length < 2) continue;
    out.push({ ...r, options });
  }
  return out;
}

export const PUBLIC_SOURCES_AS_TEXT = PUBLIC_SOURCES.join(", ");
