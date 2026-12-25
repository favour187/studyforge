"use client";

import * as React from "react";
import Link from "next/link";
import { cn, formatDuration, relativeTime } from "@/lib/utils";
import { Button, Badge, Tabs, Alert, ProgressBar, RichText } from "@/components/ui";
import { StartAttemptModal } from "@/components/start-attempt";
import {
  CheckCircle2,
  XCircle,
  MinusCircle,
  ChevronDown,
  Lightbulb,
  Target,
  Clock,
  TrendingUp,
} from "lucide-react";

type SubjectBreak = { subjectId: string; subjectName: string; total: number; correct: number; incorrect: number; skipped: number; percent: number };
type TopicBreak = { topicId: string; topicName: string; subjectName: string; total: number; correct: number; percent: number };

type Result = {
  attemptId: string;
  score: number;
  total: number;
  percent: number;
  correct: number;
  incorrect: number;
  skipped: number;
  timeUsedSeconds: number;
  bySubject: SubjectBreak[];
  byTopic: TopicBreak[];
  passed: boolean;
};

type ReviewQ = {
  id: string;
  stem: string;
  subjectName: string;
  topicName: string | null;
  difficulty: string;
  explanation: string | null;
  hint: string | null;
  options: { id: string; label: string; text: string }[];
  selectedOptionId: string | null;
  isCorrect: boolean | null;
};

export function ResultClient({
  examName,
  attemptId,
  result,
  review,
  passScore,
  previousBest,
  durationMinutes,
  submittedAt,
}: {
  examName: string;
  attemptId: string;
  result: Result;
  review: ReviewQ[];
  passScore: number;
  previousBest: number | null;
  durationMinutes: number;
  submittedAt?: string | null;
}) {
  const [tab, setTab] = React.useState<"overview" | "review">("overview");
  const [filter, setFilter] = React.useState<"all" | "wrong" | "skipped">("all");
  const [retryOpen, setRetryOpen] = React.useState(false);

  const tone =
    result.percent >= 70 ? "success" : result.percent >= passScore ? "warning" : "danger";
  const delta = previousBest !== null ? Math.round(result.percent - previousBest) : null;

  const filtered = review.filter((q) => {
    if (filter === "wrong") return q.isCorrect === false;
    if (filter === "skipped") return q.selectedOptionId === null;
    return true;
  });

  const weakTopics = result.byTopic.filter((t) => t.percent < 60).slice(0, 5);
  const strongTopics = [...result.byTopic].sort((a, b) => b.percent - a.percent).slice(0, 3);

  return (
    <div className="mt-4">
      {/* -------------------------------------------------------- score card */}
      <section className="overflow-hidden rounded-card border border-line bg-surface">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 p-5 sm:p-7 lg:grid-cols-[auto_1fr] lg:items-center">
          <div className="flex items-center gap-5 lg:block">
            <div
              className={cn(
                "relative flex h-32 w-32 shrink-0 items-center justify-center rounded-full",
                tone === "success" ? "bg-success-soft" : tone === "warning" ? "bg-warning-soft" : "bg-danger-soft",
              )}
            >
              <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
                <circle cx="60" cy="60" r="52" fill="none" strokeWidth="10" className="stroke-line" />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  strokeWidth="10"
                  strokeLinecap="round"
                  className={cn(
                    "transition-[stroke-dashoffset] duration-1000",
                    tone === "success" ? "stroke-success" : tone === "warning" ? "stroke-warning" : "stroke-danger",
                  )}
                  strokeDasharray={2 * Math.PI * 52}
                  strokeDashoffset={2 * Math.PI * 52 * (1 - result.percent / 100)}
                />
              </svg>
              <div className="relative text-center">
                <p className={cn("text-3xl font-bold tabular-nums", tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-danger")}>
                  {Math.round(result.percent)}%
                </p>
                <p className="text-[0.6875rem] font-medium text-ink-muted">
                  {result.score}/{result.total}
                </p>
              </div>
            </div>

            <div className="lg:mt-4 lg:text-center">
              <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                {examName}
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                {submittedAt ? `Submitted ${relativeTime(submittedAt)}` : "Attempt summary"}
              </p>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">
                {result.passed ? "Solid work — you passed this set." : "Not there yet — here's exactly what to fix."}
              </h1>
              {delta !== null && delta !== 0 ? (
                <Badge tone={delta > 0 ? "success" : "danger"}>
                  <TrendingUp className="h-3 w-3" aria-hidden />
                  {delta > 0 ? "+" : ""}
                  {delta}% vs best
                </Badge>
              ) : null}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-control border border-line bg-line sm:grid-cols-4">
              {[
                { label: "Correct", value: result.correct, cls: "text-success" },
                { label: "Incorrect", value: result.incorrect, cls: "text-danger" },
                { label: "Skipped", value: result.skipped, cls: "text-warning" },
                { label: "Time used", value: formatDuration(result.timeUsedSeconds), cls: "text-ink" },
              ].map((s) => (
                <div key={s.label} className="bg-surface px-3.5 py-3">
                  <p className="text-[0.625rem] font-semibold uppercase tracking-wider text-ink-muted">
                    {s.label}
                  </p>
                  <p className={cn("mt-0.5 text-lg font-semibold tabular-nums", s.cls)}>{s.value}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button onClick={() => setRetryOpen(true)}>
                Practise your weak topics
              </Button>
              <Link
                href="/analytics"
                className="btn btn-secondary"
              >
                Open analytics
              </Link>
              <span className="text-xs text-ink-muted">
                Pass mark {passScore}% · paper length {durationMinutes} min
              </span>
            </div>
          </div>
        </div>

        {/* weak / strong signals */}
        {(weakTopics.length > 0 || strongTopics.length > 0) && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-px border-t border-line bg-line sm:grid-cols-2">
            {weakTopics.length > 0 && (
              <div className="bg-surface p-5">
                <h2 className="flex items-center gap-1.5 text-[0.8125rem] font-semibold uppercase tracking-wider text-danger">
                  <Target className="h-4 w-4" aria-hidden />
                  Costing you marks
                </h2>
                <ul className="mt-3 space-y-2.5">
                  {weakTopics.map((t) => (
                    <li key={t.topicId} className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{t.topicName}</span>
                        <span className="block text-[0.6875rem] text-ink-muted">{t.subjectName}</span>
                      </span>
                      <span className="shrink-0">
                        <ProgressBar value={t.percent} tone="danger" className="w-20" />
                      </span>
                      <span className="w-9 shrink-0 text-right text-xs font-semibold tabular-nums text-danger">
                        {t.percent}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {strongTopics.length > 0 && (
              <div className="bg-surface p-5">
                <h2 className="flex items-center gap-1.5 text-[0.8125rem] font-semibold uppercase tracking-wider text-success">
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                  Working well
                </h2>
                <ul className="mt-3 space-y-2.5">
                  {strongTopics.map((t) => (
                    <li key={t.topicId} className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{t.topicName}</span>
                        <span className="block text-[0.6875rem] text-ink-muted">{t.subjectName}</span>
                      </span>
                      <span className="shrink-0">
                        <ProgressBar value={t.percent} tone="success" className="w-20" />
                      </span>
                      <span className="w-9 shrink-0 text-right text-xs font-semibold tabular-nums text-success">
                        {t.percent}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ------------------------------------------------------------ tabs */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: "Breakdown" },
            { id: "review", label: "Question review", count: review.length },
          ]}
        />
        {tab === "review" && (
          <Tabs
            size="sm"
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: "all", label: "All", count: review.length },
              { id: "wrong", label: "Wrong", count: review.filter((q) => q.isCorrect === false).length },
              { id: "skipped", label: "Skipped", count: review.filter((q) => !q.selectedOptionId).length },
            ]}
          />
        )}
      </div>

      {tab === "overview" ? (
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
          <section className="card p-5" aria-labelledby="subj-heading">
            <h2 id="subj-heading" className="text-[0.8125rem] font-semibold uppercase tracking-wider text-ink-muted">
              Subject performance
            </h2>
            {result.bySubject.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">No subject data.</p>
            ) : (
              <ul className="mt-3 space-y-3.5">
                {result.bySubject.map((s) => (
                  <li key={s.subjectId}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">{s.subjectName}</span>
                      <span className="flex items-center gap-2 tabular-nums">
                        <span className="text-ink-muted">
                          {s.correct}/{s.total}
                        </span>
                        <Badge
                          tone={s.percent >= 70 ? "success" : s.percent >= 50 ? "warning" : "danger"}
                        >
                          {s.percent}%
                        </Badge>
                      </span>
                    </div>
                    <ProgressBar
                      value={s.percent}
                      tone={s.percent >= 70 ? "success" : s.percent >= 50 ? "warning" : "danger"}
                      className="mt-1.5"
                      label={`${s.subjectName} accuracy`}
                    />
                    {s.skipped > 0 ? (
                      <p className="mt-1 text-[0.6875rem] text-ink-muted">{s.skipped} skipped</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5" aria-labelledby="topic-heading">
            <h2 id="topic-heading" className="text-[0.8125rem] font-semibold uppercase tracking-wider text-ink-muted">
              Topic performance
            </h2>
            {result.byTopic.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">No topic data.</p>
            ) : (
              <ul className="mt-3 max-h-[19rem] space-y-3 overflow-y-auto scroll-thin">
                {[...result.byTopic]
                  .sort((a, b) => a.percent - b.percent)
                  .map((t) => (
                    <li key={t.topicId} className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{t.topicName}</span>
                        <span className="block text-[0.6875rem] text-ink-muted">
                          {t.subjectName} · {t.correct}/{t.total}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-xs font-semibold tabular-nums",
                          t.percent >= 70 ? "text-success" : t.percent >= 50 ? "text-warning" : "text-danger",
                        )}
                      >
                        {t.percent}%
                      </span>
                    </li>
                  ))}
              </ul>
            )}
          </section>

          <section className="card p-5 lg:col-span-2" aria-labelledby="next-heading">
            <h2 id="next-heading" className="flex items-center gap-1.5 text-[0.8125rem] font-semibold uppercase tracking-wider text-ink-muted">
              <Lightbulb className="h-4 w-4 text-secondary" aria-hidden />
              What to do next
            </h2>
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
              <div className="rounded-control border border-line bg-canvas p-3.5">
                <p className="text-sm font-semibold">
                  {weakTopics.length > 0 ? `Drill ${weakTopics[0].topicName}` : "Review every explanation"}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  {weakTopics.length > 0
                    ? `You scored ${weakTopics[0].percent}% here. Run a focused practice set on it.`
                    : "Open the review tab and read why each answer is correct."}
                </p>
              </div>
              <div className="rounded-control border border-line bg-canvas p-3.5">
                <p className="text-sm font-semibold">Ask the AI tutor</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Paste any question you got wrong and get a step-by-step breakdown.
                </p>
                <Link href="/tutor" className="mt-2 inline-block text-xs font-medium text-primary hover:underline">
                  Open tutor →
                </Link>
              </div>
              <div className="rounded-control border border-line bg-canvas p-3.5">
                <p className="text-sm font-semibold">Schedule a re-test</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Add a follow-up task to your planner so this doesn&apos;t slip.
                </p>
                <Link href="/planner" className="mt-2 inline-block text-xs font-medium text-primary hover:underline">
                  Open planner →
                </Link>
              </div>
            </div>
          </section>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {filtered.length === 0 ? (
            <p className="rounded-card border border-dashed border-line-strong bg-surface px-4 py-8 text-center text-sm text-ink-muted">
              Nothing in this filter — nice work.
            </p>
          ) : (
            filtered.map((q, i) => <ReviewItem key={q.id} q={q} number={i + 1} />)
          )}
        </div>
      )}

      <StartAttemptModal
        open={retryOpen}
        onClose={() => setRetryOpen(false)}
        exam={{
          id: "",
          slug: "",
          name: examName,
          duration_minutes: durationMinutes,
          default_question_count: result.total,
        }}
        subjects={[]}
      />
      <span hidden data-attempt={attemptId} />
    </div>
  );
}

function ReviewItem({ q, number }: { q: ReviewQ; number: number }) {
  const [open, setOpen] = React.useState(false);
  const correctIds = (q as ReviewQ & { correctOptionIds?: string[] }).correctOptionIds;

  return (
    <article className="overflow-hidden rounded-card border border-line bg-surface">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-canvas"
        aria-expanded={open}
      >
        <span
          className={cn(
            "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
            q.isCorrect === true
              ? "bg-success-soft text-success"
              : q.selectedOptionId === null
                ? "bg-warning-soft text-warning"
                : "bg-danger-soft text-danger",
          )}
          aria-hidden
        >
          {q.isCorrect === true ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : q.selectedOptionId === null ? (
            <MinusCircle className="h-4 w-4" />
          ) : (
            <XCircle className="h-4 w-4" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
              Q{number}
            </span>
            <Badge tone="neutral">{q.subjectName}</Badge>
            {q.topicName ? <Badge tone="secondary">{q.topicName}</Badge> : null}
          </span>
          <span className="mt-1.5 block text-sm font-medium leading-relaxed"><RichText text={q.stem} /></span>
        </span>
        <ChevronDown
          className={cn("mt-1 h-4 w-4 shrink-0 text-ink-muted transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>

      {open && (
        <div className="border-t border-line px-4 py-4">
          <ul className="space-y-2">
            {q.options.map((o) => {
              const selected = q.selectedOptionId === o.id;
              const isCorrectOption = correctIds ? correctIds.includes(o.id) : undefined;
              return (
                <li
                  key={o.id}
                  className={cn(
                    "flex items-start gap-2.5 rounded-control border px-3 py-2 text-sm",
                    isCorrectOption
                      ? "border-success/40 bg-success-soft"
                      : selected
                        ? "border-danger/40 bg-danger-soft"
                        : "border-line",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[0.625rem] font-bold",
                      isCorrectOption
                        ? "border-success bg-success text-white"
                        : selected
                          ? "border-danger bg-danger text-white"
                          : "border-line-strong text-ink-muted",
                    )}
                  >
                    {o.label}
                  </span>
                  <span className="flex-1"><RichText text={o.text} /></span>
                  {isCorrectOption ? (
                    <span className="text-[0.6875rem] font-semibold text-success">Correct</span>
                  ) : selected ? (
                    <span className="text-[0.6875rem] font-semibold text-danger">Your answer</span>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {q.explanation ? (
            <div className="mt-3 rounded-control border border-accent/30 bg-accent-soft px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-[#0e7490]">
                <Lightbulb className="h-3.5 w-3.5" aria-hidden />
                Explanation
              </p>
              <p className="prose-lite mt-1.5 text-sm leading-relaxed text-ink">{q.explanation}</p>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap gap-2">
            <Link href={`/tutor?questionId=${q.id}`} className="btn btn-secondary btn-sm">
              Ask AI tutor about this
            </Link>
            <Link href="/bookmarks" className="btn btn-ghost btn-sm">
              Save to bookmarks
            </Link>
          </div>
        </div>
      )}
    </article>
  );
}
