"use client";

import * as React from "react";
import Link from "next/link";
import { Button, ProgressBar } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from "lucide-react";

export type AiPracticeQuestion = {
  id: string;
  position: number;
  stem: string;
  options: { label: string; text: string }[];
  answeredLabel: string | null;
  correctLabel: string | null;
  isCorrect: boolean | null;
  explanation: string | null;
};

export type AiPracticeSet = {
  id: string;
  examName: string;
  subjectName: string;
  examSlug: string | null;
  subjectSlug: string | null;
  year: number | null;
  total: number;
  answered: number;
  correct: number;
  status?: string;
};

/**
 * The AI practice runner: one question at a time, tutor-style instant
 * feedback (correct option + explanation the moment you answer), resume
 * where you stopped on reload, and a score card at the end.
 */
export function AiPracticeRunner({ set, questions: initial }: { set: AiPracticeSet; questions: AiPracticeQuestion[] }) {
  const [questions, setQuestions] = React.useState(initial);
  const [meta, setMeta] = React.useState(set);
  const [index, setIndex] = React.useState(() => {
    const first = initial.findIndex((q) => !q.answeredLabel);
    return first === -1 ? Math.max(initial.length - 1, 0) : first;
  });
  const [busy, setBusy] = React.useState(false);
  // "Still writing" is derived: an active set with fewer questions written
  // than its total. The poll updates it as batches land.
  const [writing, setWriting] = React.useState(set.status === "active" && initial.length < set.total);

  // The paper is still being written: poll the set — each poll also DRIVES
  // the writer forward one batch server-side. New questions appear here
  // while the student solves.
  React.useEffect(() => {
    if (set.status !== "active" || initial.length >= set.total) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const res = await fetch(`/api/practice/sets/${set.id}`, { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { set: AiPracticeSet; questions: AiPracticeQuestion[] };
          setMeta((prev) => ({
            ...prev,
            total: data.set.total,
            answered: data.set.answered,
            correct: data.set.correct,
            status: data.set.status,
          }));
          setQuestions((prev) =>
            data.questions.map((sq) => {
              const local = prev.find((p) => p.id === sq.id);
              return local?.answeredLabel && !sq.answeredLabel
                ? { ...sq, answeredLabel: local.answeredLabel, correctLabel: local.correctLabel, isCorrect: local.isCorrect, explanation: local.explanation }
                : sq;
            }),
          );
          const still = data.set.status === "active" && data.questions.length < data.set.total;
          setWriting(still);
          if (!still) return;
        }
      } catch {
        /* next poll retries */
      }
      if (!stopped) timer = setTimeout(tick, 5000);
    };
    timer = setTimeout(tick, 4000);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [set.id, set.status]);

  const q = questions[index];
  const answeredCount = questions.filter((x) => x.answeredLabel).length;
  const done = !writing && questions.length > 0 && answeredCount >= meta.total;
  const caughtUp = writing && answeredCount === questions.length;
  const score = answeredCount ? Math.round((set.correct / answeredCount) * 100) : 0;

  async function answer(label: string) {
    if (!q || q.answeredLabel || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/practice/answer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ questionId: q.id, label }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        isCorrect?: boolean;
        correctLabel?: string;
        explanation?: string | null;
      };
      if (res.ok && data.correctLabel) {
        setQuestions((prev) =>
          prev.map((x) =>
            x.id === q.id
              ? {
                  ...x,
                  answeredLabel: label,
                  correctLabel: data.correctLabel ?? null,
                  isCorrect: data.isCorrect ?? false,
                  explanation: data.explanation ?? null,
                }
              : x,
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  const backHref = set.examSlug && set.subjectSlug ? `/exams/${set.examSlug}/${set.subjectSlug}` : "/exams";

  return (
    <div className="mx-auto max-w-2xl">
      <Link href={backHref} className="text-sm font-medium text-ink-muted hover:text-ink">
        ← {set.examName} {set.subjectName}
      </Link>

      <div className="mt-4 rounded-card border border-line bg-surface p-5">
        <p className="flex flex-wrap items-center gap-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-primary">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          AI-generated practice
        </p>
        <h1 className="mt-1 text-xl font-semibold">
          {set.subjectName} drill{set.year ? ` · ${set.year} style` : ""}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Written by AI in the style of real {set.examName} {set.year ?? ""} past questions — always
          labelled, never mixed with the real bank.
        </p>
        <div className="mt-4">
          <ProgressBar value={meta.total ? (answeredCount / meta.total) * 100 : 0} aria-label="Progress" />
          <p className="mt-1.5 text-xs text-ink-muted">
            {answeredCount} of {meta.total} answered · {meta.correct} correct
          </p>
        </div>
        {writing ? (
          <p className="mt-3 flex items-center gap-1.5 rounded-control border border-accent/40 bg-accent/5 px-3 py-2 text-xs font-medium text-accent">
            <Sparkles className="h-3.5 w-3.5 animate-pulse" aria-hidden />
            The AI is still writing — {questions.length} of {meta.total} questions ready. Solve now; the rest
            appear here automatically.
          </p>
        ) : null}
      </div>

      {done ? (
        <div className="mt-4 rounded-card border border-primary/25 bg-primary-soft p-6 text-center">
          <p className="text-3xl font-bold text-primary">{score}%</p>
          <p className="mt-1 text-sm text-ink">
            {meta.correct} of {meta.total} correct — {score >= 80 ? "exam-ready on this set" : score >= 50 ? "solid, tighten the weak spots" : "this topic needs another pass"}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link href={backHref} className="btn btn-primary">
              Practise the real past questions
            </Link>
            <Link href="/exams" className="btn btn-ghost">
              Other subjects
            </Link>
          </div>
          <details className="mt-5 text-left">
            <summary className="cursor-pointer text-sm font-medium text-primary">
              Review all questions
            </summary>
            <div className="mt-3 space-y-3">
              {questions.map((x) => (
                <div key={x.id} className="rounded-card border border-line bg-canvas p-3 text-sm">
                  <p className="font-medium">
                    {x.position}. {x.stem}
                  </p>
                  <p className={cn("mt-1", x.isCorrect ? "text-success" : "text-danger")}>
                    Your answer: {x.answeredLabel} {x.isCorrect ? "✓" : `✗ (correct: ${x.correctLabel})`}
                  </p>
                </div>
              ))}
            </div>
          </details>
        </div>
      ) : q ? (
        <div className="mt-4 rounded-card border border-line bg-surface p-5">
          <p className="text-[0.6875rem] font-medium text-ink-muted">
            Question {q.position} of {set.total}
          </p>
          <p className="mt-2 text-base font-medium leading-relaxed">{q.stem}</p>
          <div className="mt-4 space-y-2">
            {q.options.map((o) => {
              const state = !q.answeredLabel
                ? "idle"
                : o.label === q.correctLabel
                  ? "correct"
                  : o.label === q.answeredLabel
                    ? "wrong"
                    : "muted";
              return (
                <button
                  key={o.label}
                  type="button"
                  disabled={Boolean(q.answeredLabel) || busy}
                  onClick={() => answer(o.label)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors",
                    state === "idle" && "border-line bg-canvas hover:border-primary/40",
                    state === "correct" && "border-success/50 bg-success-soft",
                    state === "wrong" && "border-danger/50 bg-danger-soft",
                    state === "muted" && "border-line bg-canvas opacity-60",
                    (Boolean(q.answeredLabel) || busy) && "cursor-default",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs font-bold",
                      state === "correct" && "border-success text-success",
                      state === "wrong" && "border-danger text-danger",
                      (state === "idle" || state === "muted") && "border-line text-ink-muted",
                    )}
                  >
                    {state === "correct" ? <Check className="h-3.5 w-3.5" /> : state === "wrong" ? <X className="h-3.5 w-3.5" /> : o.label}
                  </span>
                  <span className="leading-relaxed">{o.text}</span>
                </button>
              );
            })}
          </div>

          {q.answeredLabel && (
            <div
              className={cn(
                "mt-4 rounded-xl p-3.5 text-sm leading-relaxed",
                q.isCorrect ? "bg-success-soft text-ink" : "bg-danger-soft text-ink",
              )}
            >
              <p className="font-semibold">{q.isCorrect ? "Correct!" : `Not quite — the answer is ${q.correctLabel}`}</p>
              {q.explanation ? <p className="mt-1 text-ink-muted">{q.explanation}</p> : null}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between">
            <Button variant="ghost" size="sm" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>
              <ArrowLeft className="h-4 w-4" /> Previous
            </Button>
            {caughtUp && index === questions.length - 1 ? (
              <p className="text-xs font-medium text-ink-muted">
                You have reached the last ready question — the AI is writing more…
              </p>
            ) : (
              <Button
                size="sm"
                onClick={() => setIndex((i) => Math.min(questions.length - 1, i + 1))}
                disabled={index === questions.length - 1}
              >
                Next <ArrowRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
