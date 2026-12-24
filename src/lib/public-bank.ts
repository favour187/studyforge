/**
 * Public question bank surface — the data behind the marketing pages that
 * search engines and signed-out visitors hit hardest.
 *
 * Two protections:
 *  1. unstable_cache (1h) — crawlers re-hitting thousands of public pages no
 *     longer translate into D1 row reads; that is what exhausts the free
 *     tier's daily read quota.
 *  2. Snapshot fallback — if both D1 and the Neon mirror are unavailable
 *     (quota day), the pages still render from the bundled production
 *     catalog (real data, no user rows).
 */
import { unstable_cache } from "next/cache";
import { query } from "@/lib/db";
import { withCatalogFallback, snap } from "@/lib/catalog-fallback";

/** Only these (MIT-licensed) sources may appear on public pages. */
export const PUBLIC_SOURCES = ["exam-prep-ng", "exampadi"] as const;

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

type SnapSubject = {
  id: string;
  exam_id: string;
  slug: string;
  name: string;
  question_count: number;
};

function snapExams(): PublicExam[] {
  const subjects = snap.subjects() as unknown as SnapSubject[];
  return (snap.exams() as unknown as { id: string; slug: string; name: string; question_count: number }[]).map(
    (e) => ({
      id: e.id,
      slug: e.slug,
      name: e.name,
      question_count: e.question_count ?? 0,
      subject_count: subjects.filter((s) => s.exam_id === e.id).length,
      first_year: null,
      last_year: null,
    }),
  );
}

function snapSubjects(examId: string): PublicSubject[] {
  return (snap.subjects(examId) as unknown as PublicSubject[])
    .sort((a, b) => (b.question_count ?? 0) - (a.question_count ?? 0) || a.name.localeCompare(b.name));
}

/* --------------------------------------------------------------- exams */

const listPublicExamsCached = unstable_cache(
  async () => {
    try {
      return await query<PublicExam>(
        `SELECT e.id, e.slug, e.name,
                (SELECT count(*) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS question_count,
                (SELECT count(DISTINCT q.subject_id) FROM questions q WHERE q.exam_id = e.id AND q.is_active) AS subject_count,
                (SELECT min(q.year) FROM questions q WHERE q.exam_id = e.id AND q.is_active AND q.year IS NOT NULL) AS first_year,
                (SELECT max(q.year) FROM questions q WHERE q.exam_id = e.id AND q.is_active AND q.year IS NOT NULL) AS last_year
           FROM examinations e
          WHERE e.is_active
          ORDER BY e.position`,
      );
    } catch (err) {
      console.error("[catalog] public exams read unavailable — snapshot:", err);
      return snapExams();
    }
  },
  ["public-exams-v1"],
  { revalidate: 3600 },
);

export async function listPublicExams(): Promise<PublicExam[]> {
  return withCatalogFallback(listPublicExamsCached, snapExams);
}

export async function getPublicExam(slug: string): Promise<PublicExam | null> {
  return withCatalogFallback(
    async () => {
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
    },
    () => snapExams().find((e) => e.slug === slug) ?? null,
    { emptyIsMiss: true },
  );
}

/* ------------------------------------------------------------ subjects */

export async function listPublicSubjects(examId: string, limit = 60): Promise<PublicSubject[]> {
  return withCatalogFallback(
    async () =>
      query<PublicSubject>(
        `SELECT s.id, s.slug, s.name,
                (SELECT count(*) FROM questions q WHERE q.subject_id = s.id AND q.is_active) AS question_count,
                (SELECT min(q.year) FROM questions q WHERE q.subject_id = s.id AND q.is_active AND q.year IS NOT NULL) AS first_year,
                (SELECT max(q.year) FROM questions q WHERE q.subject_id = s.id AND q.is_active AND q.year IS NOT NULL) AS last_year
           FROM subjects s
          WHERE s.exam_id = ?1
          ORDER BY question_count DESC, s.name ASC
          LIMIT ?2`,
        [examId, limit],
      ),
    () => snapSubjects(examId).slice(0, limit),
    { emptyIsMiss: true },
  );
}

export async function getPublicSubject(examId: string, subjectSlug: string): Promise<PublicSubject | null> {
  return withCatalogFallback(
    async () => {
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
    },
    () => snapSubjects(examId).find((s) => s.slug === subjectSlug) ?? null,
    { emptyIsMiss: true },
  );
}

/* ------------------------------------------------- sample questions */

type SnapSampleQ = {
  id: string;
  stem: string;
  explanation: string | null;
  year: number | null;
  subject_id: string;
  options: [string, string][];
};

function snapSamples(subjectId: string, limit: number): PublicQuestion[] {
  const name = (snap.subjects() as unknown as SnapSubject[]).find((s) => s.id === subjectId)?.name ?? "";
  return (snap.sampleQuestions(subjectId) as unknown as SnapSampleQ[])
    .slice(0, limit)
    .map((q) => ({
      id: q.id,
      stem: q.stem,
      explanation: q.explanation,
      year: q.year,
      subject_name: name,
      options: q.options.map(([label, text]) => ({ label, text, is_correct: false })),
    }));
}

const samplePublicQuestionsCached = unstable_cache(
  async (examId: string | undefined, subjectId: string | undefined, limit: number) => {
    const filter = subjectId ? `q.subject_id = ?1` : examId ? `q.exam_id = ?1` : `1=0`;
    const param = subjectId ?? examId ?? "";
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
  },
  ["public-samples-v1"],
  { revalidate: 3600 },
);

/** A few real, explained questions (MIT sources only) for public pages. */
export async function samplePublicQuestions(
  where: { examId?: string; subjectId?: string },
  limit = 3,
): Promise<PublicQuestion[]> {
  return withCatalogFallback(
    () => samplePublicQuestionsCached(where.examId, where.subjectId, limit),
    () => (where.subjectId ? snapSamples(where.subjectId, limit) : []),
  );
}

export const PUBLIC_SOURCES_AS_TEXT = PUBLIC_SOURCES.join(", ");
