"use client";

import * as React from "react";
import Link from "next/link";
import { Button, ButtonLink, Badge, EmptyState, Spinner, Alert, Tabs } from "@/components/ui";
import { cn, parseDbTime, relativeTime } from "@/lib/utils";
import { TrendingUp, Target, Flame, Clock, ArrowRight, Lightbulb, AlertTriangle, Award } from "lucide-react";

type Overview = {
  questionsAnswered: number;
  accuracy: number;
  studyMinutes: number;
  streakDays: number;
  attemptsCount: number;
  avgPercent: number;
  bestPercent: number;
  trend: { day: string; answered: number; correct: number; accuracy: number }[];
};

type SubjectStat = {
  subjectId: string;
  subjectName: string;
  examName: string;
  colour: string;
  answered: number;
  correct: number;
  accuracy: number;
  lastPractised: string | null;
};

type TopicStat = {
  topicId: string;
  topicName: string;
  subjectName: string;
  answered: number;
  correct: number;
  accuracy: number;
  avgTimeMs: number;
};

type HistoryItem = {
  id: string;
  exam_name: string;
  mode: string;
  score_percent: number;
  correct_count: number;
  total_questions: number;
  submitted_at: string;
};

type Rec = {
  kind: "weak" | "strong" | "new";
  title: string;
  body: string;
  subjectName: string;
  topicName: string;
  accuracy: number | null;
};

export function AnalyticsClient() {
  const [data, setData] = React.useState<{
    overview: Overview;
    subjects: SubjectStat[];
    topics: TopicStat[];
    history: HistoryItem[];
    recommendations: Rec[];
  } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [range, setRange] = React.useState<"7" | "30" | "90">("30");

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/analytics?days=${range}`);
      if (!res.ok) throw new Error();
      const d = await res.json();
      setData(d);
      setError(null);
    } catch {
      setError("Could not load your analytics.");
    } finally {
      setLoading(false);
    }
  }, [range]);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-6xl py-16">
        <Spinner label="Crunching your numbers…" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-3xl py-16">
        <Alert onDismiss={() => setError(null)}>{error}</Alert>
      </div>
    );
  }

  if (!data) return null;

  const { overview, subjects, topics, history, recommendations } = data;
  const weak = topics.filter((t) => t.accuracy < 60 && t.answered >= 3).slice(0, 8);
  const strong = topics.filter((t) => t.accuracy >= 80 && t.answered >= 3).slice(0, 5);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Performance analytics</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Every question you&apos;ve answered, where you&apos;re strong, and what to study next.
          </p>
        </div>
        <Tabs
          value={range}
          onChange={setRange}
          tabs={[
            { id: "7", label: "7 days" },
            { id: "30", label: "30 days" },
            { id: "90", label: "90 days" },
          ]}
        />
      </div>

      {/* headline stats */}
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          icon={<Target className="h-4 w-4 text-primary" />}
          label="Accuracy"
          value={`${Math.round(overview.accuracy)}%`}
          sub={`${overview.questionsAnswered} questions answered`}
        />
        <Stat
          icon={<TrendingUp className="h-4 w-4 text-success" />}
          label="Average score"
          value={`${Math.round(overview.avgPercent)}%`}
          sub={`Best attempt ${Math.round(overview.bestPercent)}%`}
        />
        <Stat
          icon={<Flame className="h-4 w-4 text-warning" />}
          label="Study streak"
          value={`${overview.streakDays} day${overview.streakDays === 1 ? "" : "s"}`}
          sub={`${overview.attemptsCount} timed attempts`}
        />
        <Stat
          icon={<Clock className="h-4 w-4 text-accent" />}
          label="Focus time"
          value={`${Math.round(overview.studyMinutes / 60)}h`}
          sub={`${overview.studyMinutes} minutes logged`}
        />
      </div>

      {/* accuracy trend */}
      <div className="mt-6 rounded-card border border-line bg-surface p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Accuracy trend</h2>
          <span className="text-xs text-ink-muted">last {range} days</span>
        </div>
        {overview.trend.length === 0 ? (
          <p className="mt-4 text-sm text-ink-muted">
            No answers in this window yet —{" "}
            <Link href="/exams" className="font-medium text-primary hover:underline">
              start a practice run
            </Link>{" "}
            to build your trend line.
          </p>
        ) : (
          <TrendChart points={overview.trend} />
        )}
      </div>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        {/* subjects */}
        <div className="rounded-card border border-line bg-surface p-5">
          <h2 className="text-sm font-semibold">By subject</h2>
          {subjects.length === 0 ? (
            <p className="mt-4 text-sm text-ink-muted">No subject data yet.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {subjects.map((s) => (
                <li key={s.subjectId}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {s.subjectName}
                      <span className="ml-1.5 font-normal text-ink-muted">· {s.examName}</span>
                    </span>
                    <span className="text-ink-muted">
                      {Math.round(s.accuracy)}% of {s.answered}
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-2 overflow-hidden rounded-full bg-canvas"
                    role="progressbar"
                    aria-valuenow={Math.round(s.accuracy)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${s.subjectName} accuracy`}
                  >
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(2, Math.round(s.accuracy))}%`,
                        background: s.colour || "#7C3AED",
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* recommendations */}
        <div className="rounded-card border border-line bg-surface p-5">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Lightbulb className="h-4 w-4 text-warning" aria-hidden />
            Recommended next
          </h2>
          {recommendations.length === 0 ? (
            <p className="mt-4 text-sm text-ink-muted">
              Answer a few questions and we&apos;ll suggest what to study next.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {recommendations.map((r, i) => (
                <li
                  key={i}
                  className={cn(
                    "rounded-xl border p-3",
                    r.kind === "weak"
                      ? "border-danger/30 bg-danger/5"
                      : r.kind === "strong"
                        ? "border-success/30 bg-success/5"
                        : "border-line bg-canvas",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Badge tone={r.kind === "weak" ? "danger" : r.kind === "strong" ? "success" : "neutral"}>
                      {r.kind === "weak" ? (
                        <>
                          <AlertTriangle className="h-3 w-3" aria-hidden />
                          Weak
                        </>
                      ) : r.kind === "strong" ? (
                        <>
                          <Award className="h-3 w-3" aria-hidden />
                          Strength
                        </>
                      ) : (
                        "New"
                      )}
                    </Badge>
                    <span className="truncate text-xs font-medium">
                      {r.subjectName} · {r.topicName}
                    </span>
                    {r.accuracy !== null ? (
                      <span className="ml-auto shrink-0 text-xs text-ink-muted">
                        {Math.round(r.accuracy)}%
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{r.body}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* weak / strong topics */}
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <div className="rounded-card border border-line bg-surface p-5">
          <h2 className="text-sm font-semibold text-danger">Topics to work on</h2>
          {weak.length === 0 ? (
            <p className="mt-4 text-sm text-ink-muted">
              Nothing flagged yet — keep practising and weak topics will surface here.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {weak.map((t) => (
                <li key={t.topicId} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{t.topicName}</p>
                    <p className="text-[0.6875rem] text-ink-muted">
                      {t.subjectName} · {t.correct}/{t.answered} correct ·{" "}
                      {Math.round(t.avgTimeMs / 1000)}s avg
                    </p>
                  </div>
                  <Badge tone="danger">{Math.round(t.accuracy)}%</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-card border border-line bg-surface p-5">
          <h2 className="text-sm font-semibold text-success">Your strengths</h2>
          {strong.length === 0 ? (
            <p className="mt-4 text-sm text-ink-muted">
              Keep practising — strengths appear once you hit 80%+ on a topic.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {strong.map((t) => (
                <li key={t.topicId} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{t.topicName}</p>
                    <p className="text-[0.6875rem] text-ink-muted">
                      {t.subjectName} · {t.correct}/{t.answered} correct
                    </p>
                  </div>
                  <Badge tone="success">{Math.round(t.accuracy * 100)}%</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* history */}
      <div className="mt-6 rounded-card border border-line bg-surface p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Attempt history</h2>
          <Link href="/results" className="text-xs font-medium text-primary hover:underline">
            View all
          </Link>
        </div>
        {history.length === 0 ? (
          <EmptyState
            className="mt-4"
            icon={<TrendingUp className="h-5 w-5" />}
            title="No attempts yet"
            description="Take a timed mock or a quick practice session and your history will appear here."
            action={
              <ButtonLink href="/exams" size="sm">
                Browse exams <ArrowRight className="h-4 w-4" />
              </ButtonLink>
            }
          />
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {history.slice(0, 10).map((h) => (
              <li key={h.id}>
                <Link
                  href={`/results/${h.id}`}
                  className="flex items-center gap-3 py-2.5 hover:bg-canvas"
                >
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                      h.score_percent >= 70
                        ? "bg-success/15 text-success"
                        : h.score_percent >= 50
                          ? "bg-warning/15 text-warning"
                          : "bg-danger/15 text-danger",
                    )}
                  >
                    {Math.round(h.score_percent)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{h.exam_name}</p>
                    <p className="text-[0.6875rem] text-ink-muted">
                      {h.mode} · {h.correct_count}/{h.total_questions} · {parseDbTime(h.submitted_at) ? relativeTime(parseDbTime(h.submitted_at) as Date) : "—"}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Stat({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
        {icon}
        {label}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[0.6875rem] text-ink-muted">{sub}</p>
    </div>
  );
}

function TrendChart({ points }: { points: { day: string; accuracy: number; answered: number }[] }) {
  const w = 640;
  const h = 140;
  const pad = 8;
  const n = points.length;
  const x = (i: number) => (n === 1 ? w / 2 : pad + (i * (w - pad * 2)) / (n - 1));
  const y = (acc: number) => h - pad - acc * (h - pad * 2);

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.accuracy).toFixed(1)}`).join(" ");
  const area = `${line} L${x(n - 1).toFixed(1)},${h - pad} L${x(0).toFixed(1)},${h - pad} Z`;

  return (
    <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="Accuracy chart">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-36 w-full min-w-[420px]"
        role="img"
        aria-label={`Accuracy trend across ${n} days`}
      >
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7C3AED" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((g) => (
          <line
            key={g}
            x1={pad}
            x2={w - pad}
            y1={y(g)}
            y2={y(g)}
            stroke="#E2E8F0"
            strokeDasharray="3 4"
          />
        ))}
        <path d={area} fill="url(#trendFill)" />
        <path d={line} fill="none" stroke="#7C3AED" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.accuracy)} r="3" fill="#7C3AED" />
        ))}
      </svg>
      <div className="mt-1 flex justify-between text-[0.625rem] text-ink-muted">
        <span>{points[0]?.day}</span>
        <span>100% top · 0% bottom</span>
        <span>{points[n - 1]?.day}</span>
      </div>
    </div>
  );
}
