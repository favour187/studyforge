/**
 * Catalog fallback — the outage safety net.
 *
 * D1's free tier has a daily row-read cap. When it is exhausted (crawlers +
 * traffic), reads fail on D1 AND on the Neon mirror for catalog tables, and
 * the exact pages new users hit first (onboarding's exam list, the public
 * past-questions pages, the library) would 500. This module serves the same
 * catalog from a bundled snapshot — real production data, no user rows —
 * captured by scripts/build-catalog-snapshot.py.
 *
 * The snapshot is a last resort: the database is always tried first
 * (including the Neon failover), and the snapshot is only served when both
 * are unavailable. Counts and content carry the snapshot's date.
 */
import snapshot from "./catalog-snapshot.json";
import { failoverWindowActive } from "./failover";

type Row = Record<string, unknown>;

export const snapshotDate: string = snapshot.generatedAt;

/**
 * Try the database; serve the snapshot only when the read fails. With
 * `emptyIsMiss`, an EMPTY result during an active failover window also
 * falls back — the Neon mirror answers empty for tables it does not carry,
 * which would otherwise render real pages as 404s on a quota day.
 */
export async function withCatalogFallback<T>(
  db: () => Promise<T>,
  fallback: () => T,
  opts?: { emptyIsMiss?: boolean },
): Promise<T> {
  try {
    const value = await db();
    const empty = value == null || (Array.isArray(value) && value.length === 0);
    if (opts?.emptyIsMiss && empty && (await failoverWindowActive())) {
      return fallback();
    }
    return value;
  } catch (err) {
    console.error("[catalog] db read unavailable — serving bundled snapshot:", err);
    return fallback();
  }
}

const exams = snapshot.examinations as Row[];
const subjects = snapshot.subjects as Row[];
const topics = snapshot.topics as Row[];
const publicSamples = snapshot.publicSamples as Record<string, Row[]>;
const libraryTexts = snapshot.libraryTexts as Row[];
const classroomRows = snapshot.classrooms as Row[];
const lessonRows = snapshot.lessonSegments as Row[];

function examSlugById(): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of exams) m.set(String(e.id), String(e.slug));
  return m;
}

export const snap = {
  exams: () => exams.map((e) => ({ ...e, is_active: 1 })) as unknown as Row[],
  examBySlug: (slug: string) =>
    (exams.find((e) => e.slug === slug) ?? null) as Row | null,
  subjects: (examId?: string) => {
    const slugById = examSlugById();
    return subjects
      .filter((s) => !examId || s.exam_id === examId)
      .map((s) => ({ ...s, exam_slug: slugById.get(String(s.exam_id)) ?? "" }));
  },
  topics: (subjectId: string) => topics.filter((t) => t.subject_id === subjectId),
  sampleQuestions: (subjectId: string) => publicSamples[subjectId] ?? [],
  library: () => libraryTexts,
  libraryText: (slug: string) => libraryTexts.find((t) => t.slug === slug) ?? null,
  classrooms: () =>
    classroomRows.map((c) => ({
      ...c,
      segments: lessonRows.filter((l) => l.classroom_id === c.id).length,
    })),
  classroom: (slug: string) => classroomRows.find((c) => c.slug === slug) ?? null,
  lessonSegments: (classroomId: string) =>
    lessonRows
      .filter((l) => l.classroom_id === classroomId)
      .sort((a, b) => Number(a.position) - Number(b.position)),
};
