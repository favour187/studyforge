import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { listExams } from "@/lib/exams";
import { query } from "@/lib/db";
import { Badge, EmptyState, ButtonLink, ProgressBar } from "@/components/ui";
import { ArrowRight, PlayCircle, History, Bookmark } from "lucide-react";
import { relativeTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Exams & Practice" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ExamsPage() {
  const user = (await getCurrentUser())!;
  const [exams, recent, inProgress, bookmarks] = await Promise.all([
    listExams(),
    query<{
      id: string;
      exam_name: string;
      score_percent: number | null;
      correct_count: number;
      total_questions: number;
      submitted_at: Date | null;
      status: string;
    }>(
      `SELECT a.id, e.name AS exam_name, a.score_percent, a.correct_count, a.total_questions,
              a.submitted_at, a.status
         FROM exam_attempts a JOIN examinations e ON e.id = a.exam_id
        WHERE a.user_id = ?1 AND a.status = 'submitted'
        ORDER BY a.submitted_at DESC LIMIT 5`,
      [user.id],
    ),
    query<{ id: string; exam_name: string; answered_count: number; total_questions: number; started_at: Date }>(
      `SELECT a.id, e.name AS exam_name, a.answered_count, a.total_questions, a.started_at
         FROM exam_attempts a JOIN examinations e ON e.id = a.exam_id
        WHERE a.user_id = ?1 AND a.status = 'in_progress'
        ORDER BY a.started_at DESC LIMIT 3`,
      [user.id],
    ),
    query<{ count: number }>(`SELECT count(*) AS count FROM bookmarks WHERE user_id = ?1`, [user.id]),
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Exams & Practice</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Pick an examination, choose your subjects, and start a session.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ButtonLink href="/bookmarks" variant="secondary" size="sm" icon={<Bookmark className="h-4 w-4" />}>
            Bookmarks ({bookmarks[0]?.count ?? 0})
          </ButtonLink>
          <ButtonLink href="/results" variant="secondary" size="sm" icon={<History className="h-4 w-4" />}>
            History
          </ButtonLink>
        </div>
      </div>

      {/* Resume unfinished attempts */}
      {inProgress.length > 0 && (
        <section className="mt-6" aria-labelledby="resume-heading">
          <h2 id="resume-heading" className="text-[0.8125rem] font-semibold uppercase tracking-wider text-ink-muted">
            Continue where you stopped
          </h2>
          <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {inProgress.map((a) => (
              <Link
                key={a.id}
                href={`/cbt/${a.id}`}
                className="card card-hover group flex items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{a.exam_name}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {a.answered_count}/{a.total_questions} answered · started {relativeTime(a.started_at)}
                  </p>
                  <ProgressBar
                    value={(a.answered_count / Math.max(1, a.total_questions)) * 100}
                    className="mt-2 max-w-40"
                  />
                </div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary transition-transform group-hover:scale-105">
                  <PlayCircle className="h-5 w-5" aria-hidden />
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Examination catalogue */}
      <section className="mt-7" aria-labelledby="catalogue-heading">
        <h2 id="catalogue-heading" className="text-[0.8125rem] font-semibold uppercase tracking-wider text-ink-muted">
          Available examinations
        </h2>
        <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)] gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {exams.map((exam) => (
            <Link
              key={exam.id}
              href={`/exams/${exam.slug}`}
              className="card card-hover group relative overflow-hidden p-5"
            >
              <span
                className="absolute inset-y-0 left-0 w-1 transition-all group-hover:w-1.5"
                style={{ background: exam.colour }}
                aria-hidden
              />
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[0.9375rem] font-semibold">{exam.name}</h3>
                  <p className="mt-0.5 text-xs text-ink-muted">{exam.board} board</p>
                </div>
                <Badge tone="primary">{exam.question_count ?? 0} Qs</Badge>
              </div>
              <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-sm leading-relaxed text-ink-muted">
                {exam.description}
              </p>
              <div className="mt-4 flex items-center justify-between text-xs text-ink-muted">
                <span>{exam.duration_minutes} min · {exam.default_question_count} Qs default</span>
                <span className="flex items-center gap-1 font-medium text-primary">
                  Open
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Recent results */}
      <section className="mt-8" aria-labelledby="recent-heading">
        <div className="flex items-center justify-between">
          <h2 id="recent-heading" className="text-[0.8125rem] font-semibold uppercase tracking-wider text-ink-muted">
            Recent results
          </h2>
          <Link href="/results" className="text-xs font-medium text-primary hover:underline">
            View all
          </Link>
        </div>
        {recent.length === 0 ? (
          <EmptyState
            className="mt-2.5"
            icon={<PlayCircle className="h-5 w-5" />}
            title="No attempts yet"
            description="Run your first timed CBT to get a baseline score — your analytics start with it."
            action={
              <ButtonLink href="/exams" size="sm">
                Choose an examination
              </ButtonLink>
            }
          />
        ) : (
          <ul className="mt-2.5 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {recent.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/results/${r.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-canvas"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{r.exam_name}</p>
                    <p className="text-xs text-ink-muted">
                      {r.submitted_at ? relativeTime(r.submitted_at) : "—"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm tabular-nums text-ink-muted">
                      {r.correct_count}/{r.total_questions}
                    </span>
                    <Badge
                      tone={
                        (r.score_percent ?? 0) >= 70
                          ? "success"
                          : (r.score_percent ?? 0) >= 50
                            ? "warning"
                            : "danger"
                      }
                    >
                      {Math.round(r.score_percent ?? 0)}%
                    </Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
