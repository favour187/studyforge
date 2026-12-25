"use client";

import * as React from "react";
import Link from "next/link";
import { Badge, ProgressBar, Button, EmptyState } from "@/components/ui";
import { StartAttemptModal } from "@/components/start-attempt";
import { ArrowRight, Timer, BookOpen, Play } from "lucide-react";

type Exam = {
  id: string;
  slug: string;
  name: string;
  board: string;
  description: string | null;
  duration_minutes: number;
  default_question_count: number;
  passing_score: number;
  colour: string;
  question_count: number;
};

type Subject = {
  id: string;
  slug: string;
  name: string;
  colour: string;
  question_count?: number;
  topic_count?: number;
  is_compulsory: boolean;
  answered_count?: number;
  correct_count?: number;
};

export function ExamDetailView({
  exam,
  subjects,
}: {
  exam: Exam;
  subjects: Subject[];
}) {
  const [open, setOpen] = React.useState(false);

  const totalQuestions = exam.question_count ?? 0;
  const totalAnswered = subjects.reduce((s, x) => s + (x.answered_count ?? 0), 0);
  const totalCorrect = subjects.reduce((s, x) => s + (x.correct_count ?? 0), 0);
  const accuracy = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : null;

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/exams" className="text-sm font-medium text-ink-muted hover:text-ink">
        ← All examinations
      </Link>

      {/* header */}
      <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface">
        <div className="relative px-5 py-6 sm:px-7">
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 w-1.5"
            style={{ background: exam.colour }}
          />
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold">{exam.name}</h1>
                <Badge tone="primary">{exam.board}</Badge>
              </div>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
                {exam.description}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
                <span className="flex items-center gap-1">
                  <Timer className="h-3.5 w-3.5" aria-hidden />
                  {exam.duration_minutes} minutes
                </span>
                <span className="flex items-center gap-1">
                  <BookOpen className="h-3.5 w-3.5" aria-hidden />
                  {totalQuestions} questions
                </span>
                <span>Pass mark: {exam.passing_score}%</span>
                <span>{subjects.length} subjects</span>
              </div>
            </div>
            <Button size="lg" onClick={() => setOpen(true)}>
              <Play className="h-4 w-4" aria-hidden />
              Start session
            </Button>
          </div>
        </div>

        {/* progress summary */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-px border-t border-line bg-line sm:grid-cols-3">
          <div className="bg-canvas px-5 py-3.5">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
              Questions attempted
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{totalAnswered}</p>
            <ProgressBar
              value={totalQuestions > 0 ? (totalAnswered / totalQuestions) * 100 : 0}
              className="mt-2"
            />
          </div>
          <div className="bg-canvas px-5 py-3.5">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
              Overall accuracy
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {accuracy === null ? "—" : `${accuracy}%`}
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              {accuracy === null ? "Attempt a session to see this" : `${totalCorrect} correct of ${totalAnswered}`}
            </p>
          </div>
          <div className="bg-canvas px-5 py-3.5">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
              Default length
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {exam.default_question_count} <span className="text-sm font-normal text-ink-muted">Qs</span>
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">Shuffled on every attempt</p>
          </div>
        </div>
      </div>

      {/* subjects */}
      <div className="mt-7 flex items-end justify-between">
        <div>
          <h2 className="text-base font-semibold">Subjects</h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            Tap a subject for topic-level practice, or start a mixed session above.
          </p>
        </div>
      </div>

      {subjects.length === 0 ? (
        <EmptyState
          className="mt-3"
          title="No subjects published yet"
          description="Question banks for this examination are being loaded."
        />
      ) : (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {subjects.map((s) => {
            const acc =
              (s.answered_count ?? 0) > 0
                ? Math.round(((s.correct_count ?? 0) / (s.answered_count ?? 1)) * 100)
                : null;
            return (
              <Link
                key={s.id}
                href={`/exams/${exam.slug}/${s.slug}`}
                className="card card-hover group p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className="flex h-9 w-9 items-center justify-center rounded-[9px] text-sm font-bold text-white"
                    style={{ background: s.colour }}
                    aria-hidden
                  >
                    {s.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="flex flex-wrap justify-end gap-1">
                    {s.is_compulsory ? <Badge tone="primary">Core</Badge> : null}
                    <Badge tone="neutral">{s.question_count} Qs</Badge>
                  </div>
                </div>
                <h3 className="mt-3 text-sm font-semibold">{s.name}</h3>
                <p className="mt-0.5 text-xs text-ink-muted">{s.topic_count} topics</p>
                <div className="mt-3 flex items-center justify-between">
                  <div className="flex-1 pr-3">
                    <ProgressBar
                      value={
                        (s.question_count ?? 0) > 0
                          ? ((s.answered_count ?? 0) / (s.question_count || 1)) * 100
                          : 0
                      }
                      tone={acc !== null && acc >= 70 ? "success" : "primary"}
                    />
                  </div>
                  <span className="text-[0.6875rem] font-medium text-ink-muted">
                    {acc === null ? "Not started" : `${acc}% accuracy`}
                  </span>
                </div>
                <span className="mt-3 flex items-center gap-1 text-xs font-medium text-primary">
                  Practise
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            );
          })}
        </div>
      )}

      <StartAttemptModal open={open} onClose={() => setOpen(false)} exam={exam} subjects={subjects} />
    </div>
  );
}
