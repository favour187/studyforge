import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getExamBySlug, listSubjects, listTopics } from "@/lib/exams";
import { queryOne } from "@/lib/db";
import { SubjectPracticePanel } from "@/components/subject-practice";
import { Badge, ProgressBar } from "@/components/ui";
import { ArrowLeft } from "lucide-react";

export const metadata: Metadata = { title: "Subject practice" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function SubjectPage({
  params,
}: {
  params: Promise<{ slug: string; subject: string }>;
}) {
  const { slug, subject: subjectSlug } = await params;
  const user = (await getCurrentUser())!;
  const exam = await getExamBySlug(slug);
  if (!exam) notFound();
  const subjects = await listSubjects(exam.id, user.id);
  const found = subjects.find((s) => s.slug === subjectSlug);
  if (!found) notFound();
  const subject = { ...found, question_count: found.question_count ?? 0 };
  const yearRow = await queryOne<{ min_y: number | null; max_y: number | null }>(
    `SELECT min(year) AS min_y, max(year) AS max_y FROM questions WHERE subject_id = ?1 AND year IS NOT NULL`,
    [subject.id],
  );
  const years =
    yearRow?.min_y && yearRow?.max_y
      ? yearRow.min_y === yearRow.max_y
        ? String(yearRow.min_y)
        : `${yearRow.min_y}–${yearRow.max_y}`
      : null;
  const topics = (await listTopics(subject.id, user.id)).map((t) => ({
    ...t,
    question_count: t.question_count ?? 0,
    answered_count: t.answered_count ?? 0,
    correct_count: t.correct_count ?? 0,
  }));

  const answered = subject.answered_count ?? 0;
  const correct = subject.correct_count ?? 0;
  const accuracy = answered > 0 ? Math.round((correct / answered) * 100) : null;

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        href={`/exams/${exam.slug}`}
        className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {exam.name}
      </Link>

      <div className="mt-4 rounded-card border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] text-lg font-bold text-white"
              style={{ background: subject.colour }}
              aria-hidden
            >
              {subject.name.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold">{subject.name}</h1>
                {subject.is_compulsory ? <Badge tone="primary">Core</Badge> : null}
              </div>
              <p className="mt-1 text-sm text-ink-muted">
                {subject.question_count} questions · {topics.length} topics
              </p>
            </div>
          </div>

          <div className="flex gap-6">
            <div>
              <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                Attempted
              </p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums">{answered}</p>
            </div>
            <div>
              <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                Accuracy
              </p>
              <p
                className={`mt-0.5 text-lg font-semibold tabular-nums ${
                  accuracy === null
                    ? "text-ink-muted"
                    : accuracy >= 70
                      ? "text-success"
                      : accuracy >= 50
                        ? "text-warning"
                        : "text-danger"
                }`}
              >
                {accuracy === null ? "—" : `${accuracy}%`}
              </p>
              <p className="text-xs text-ink-muted">This subject · all time</p>
            </div>
          </div>
        </div>

        <ProgressBar
          value={subject.question_count > 0 ? (answered / subject.question_count) * 100 : 0}
          className="mt-5"
          label="Coverage of this subject"
        />
        <p className="mt-1.5 text-xs text-ink-muted">
          {subject.question_count > 0
            ? `${Math.round((answered / subject.question_count) * 100)}% of the bank attempted`
            : "No questions yet"}
        </p>
      </div>

      <SubjectPracticePanel exam={exam} subject={{ ...subject, years }} topics={topics} />
      {/literature|use of english|english language/i.test(subject.name) ? (
        <a
          href="/library"
          className="mt-4 flex items-center justify-between gap-3 rounded-card border border-primary/30 bg-primary-soft px-4 py-3 text-sm font-medium text-ink transition-colors hover:border-primary/60"
        >
          <span>
            Books Library — the prescribed novels, drama and poems for this subject, with a free
            study guide for each.
          </span>
          <span aria-hidden>→</span>
        </a>
      ) : null}

    </div>
  );
}
