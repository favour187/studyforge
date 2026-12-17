import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getAttemptHistory } from "@/lib/analytics";
import { Badge, EmptyState, ButtonLink } from "@/components/ui";
import { relativeTime, formatDuration } from "@/lib/utils";
import { PlayCircle, History } from "lucide-react";

export const metadata: Metadata = { title: "Result history" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ResultsHistoryPage() {
  const user = (await getCurrentUser())!;
  const attempts = await getAttemptHistory(user.id, 60);

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Result history</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Every submitted attempt, newest first. Open one to review each question.
          </p>
        </div>
        <ButtonLink href="/exams" size="sm">
          <PlayCircle className="h-4 w-4" aria-hidden />
          New attempt
        </ButtonLink>
      </div>

      {attempts.length === 0 ? (
        <EmptyState
          className="mt-6"
          icon={<History className="h-5 w-5" />}
          title="No results yet"
          description="Complete a timed CBT or practice set and it will appear here with a full breakdown."
          action={
            <ButtonLink href="/exams" size="sm">
              Choose an examination
            </ButtonLink>
          }
        />
      ) : (
        <ul className="mt-6 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {attempts.map((a) => (
            <li key={a.id}>
              <Link
                href={`/results/${a.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-canvas sm:flex-nowrap"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">{a.exam_name}</p>
                    <Badge tone="neutral">{a.mode}</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {relativeTime(a.submitted_at)}
                    {a.time_used_seconds ? ` · ${formatDuration(a.time_used_seconds)}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm tabular-nums text-ink-muted">
                    {a.correct_count}/{a.total_questions}
                  </span>
                  <Badge
                    tone={a.score_percent >= 70 ? "success" : a.score_percent >= 50 ? "warning" : "danger"}
                    className="min-w-14 justify-center"
                  >
                    {Math.round(a.score_percent)}%
                  </Badge>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
