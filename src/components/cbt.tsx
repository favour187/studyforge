"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn, formatDuration, scoreTone } from "@/lib/utils";
import { Button, Badge, Alert, Spinner, Modal, ProgressBar, RichText } from "@/components/ui";
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  CheckCircle2,
  AlertTriangle,
  Send,
  Grid3x3,
  X,
} from "lucide-react";

type Option = { id: string; label: string; text: string };
type Question = {
  id: string;
  stem: string;
  difficulty: string;
  subjectName: string;
  topicName: string | null;
  options: Option[];
  year?: number | null;
  source?: string | null;
};

type AttemptPayload = {
  attempt: {
    id: string;
    mode: string;
    status: string;
    totalQuestions: number;
    answeredCount: number;
    title: string | null;
  };
  exam: { name: string; slug: string; duration_minutes: number } | null;
  questions: Question[];
  answers: { question_id: string; option_id: string | null }[];
  remainingSeconds: number | null;
};

export function CbtSession({ attemptId }: { attemptId: string }) {
  const router = useRouter();
  const [data, setData] = React.useState<AttemptPayload | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [index, setIndex] = React.useState(0);
  const [selections, setSelections] = React.useState<Record<string, string>>({});
  const [flags, setFlags] = React.useState<Set<string>>(new Set());
  const [remaining, setRemaining] = React.useState<number | null>(null);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [confirmSubmit, setConfirmSubmit] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [expired, setExpired] = React.useState(false);

  const questionAt = React.useRef(0);
  const lastChangeAt = React.useRef<number | null>(null);
  const pendingSave = React.useRef<AbortController | null>(null);

  // ------------------------------------------------------------ load attempt
  React.useEffect(() => {
    let cancelled = false;
    fetch(`/api/attempts/${attemptId}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "Failed to load");
        return body as AttemptPayload;
      }
      )
      .then((body) => {
        if (cancelled) return;
        if (body.attempt.status === "submitted") {
          router.replace(`/results/${attemptId}`);
          return;
        }
        setData(body);
        const map: Record<string, string> = {};
        for (const a of body.answers) if (a.option_id) map[a.question_id] = a.option_id;
        setSelections(map);
        setRemaining(body.remainingSeconds);
        // Resume on the first unanswered question
        const firstUnanswered = body.questions.findIndex((q) => !map[q.id]);
        setIndex(firstUnanswered >= 0 ? firstUnanswered : 0);
        questionAt.current = Date.now();
        lastChangeAt.current = Date.now();
      })
      .catch((e) => {
        if (!cancelled) setError(e.message ?? "Failed to load this attempt.");
      });
    return () => {
      cancelled = true;
    };
  }, [attemptId, router]);

  // ------------------------------------------------------------------- timer
  React.useEffect(() => {
    if (remaining === null || data === null) return;
    if (remaining <= 0) {
      setExpired(true);
      return;
    }
    const t = setInterval(() => {
      setRemaining((r) => {
        if (r === null) return r;
        if (r <= 1) {
          clearInterval(t);
          setExpired(true);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [remaining === null, data === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const questions = data?.questions ?? [];
  const current = questions[index];
  const answeredCount = React.useMemo(
    () => questions.filter((q) => selections[q.id]).length,
    [questions, selections],
  );

  // -------------------------------------------------------------- persistence
  const persistAnswer = React.useCallback(
    async (questionId: string, optionId: string | null, elapsedMs: number) => {
      pendingSave.current?.abort();
      const ctrl = new AbortController();
      pendingSave.current = ctrl;
      setSaving(true);
      try {
        const res = await fetch(`/api/attempts/${attemptId}/answers`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ questionId, optionId, timeSpentMs: Math.min(elapsedMs, 600_000) }),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          if (res.status === 409) {
            // Attempt expired mid-answer — API already submitted it
            router.replace(`/results/${attemptId}`);
            return;
          }
          setSaveError(body.error ?? "Could not save your answer.");
        } else {
          setSaveError(null);
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setSaveError("Offline — your answer is kept on this device and will retry.");
        }
      } finally {
        if (pendingSave.current === ctrl) {
          pendingSave.current = null;
          setSaving(false);
        }
      }
    },
    [attemptId, router],
  );

  function choose(optionId: string) {
    if (!current || !data) return;
    const now = Date.now();
    const elapsed = lastChangeAt.current === null ? 0 : now - lastChangeAt.current;
    lastChangeAt.current = now;
    setSelections((prev) => ({ ...prev, [current.id]: optionId }));
    void persistAnswer(current.id, optionId, elapsed);
  }

  function clearAnswer() {
    if (!current) return;
    setSelections((prev) => {
      const next = { ...prev };
      delete next[current.id];
      return next;
    });
    void persistAnswer(current.id, null, 0);
  }

  function toggleFlag(id: string) {
    setFlags((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function goTo(i: number) {
    if (i < 0 || i >= questions.length) return;
    // account for time spent on the question we're leaving
    const now = Date.now();
    const elapsed = lastChangeAt.current === null ? 0 : now - lastChangeAt.current;
    lastChangeAt.current = now;
    if (current && selections[current.id] && elapsed > 500) {
      void persistAnswer(current.id, selections[current.id], elapsed);
    }
    setIndex(i);
    setPaletteOpen(false);
  }

  // ----------------------------------------------------------- auto submit
  const doSubmit = React.useCallback(async () => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/attempts/${attemptId}/submit`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        throw new Error(body.error ?? "Could not submit.");
      }
      router.replace(`/results/${attemptId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not submit. Try again.");
      setSubmitting(false);
      setConfirmSubmit(false);
    }
  }, [attemptId, router]);

  React.useEffect(() => {
    if (expired && data && !submitting) {
      void doSubmit();
    }
  }, [expired, data, submitting, doSubmit]);

  // ------------------------------------------------------------------ states
  if (error && !data) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <Alert title="Could not open this attempt">{error}</Alert>
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" onClick={() => router.replace("/exams")}>
            Back to exams
          </Button>
        </div>
      </div>
    );
  }

  if (!data || !current) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Spinner label="Loading your paper…" />
      </div>
    );
  }

  const isLast = index === questions.length - 1;
  const flaggedCount = flags.size;
  const timeCritical = remaining !== null && remaining <= 120;
  const timeDanger = remaining !== null && remaining <= 30;

  return (
    <div className="mx-auto max-w-6xl">
      {/* -------------------------------------------------------- exam header */}
      <header className="sticky top-14 z-20 -mx-4 mb-4 border-b border-line bg-canvas/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-16">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[0.9375rem] font-semibold">
                {data.exam?.name ?? "Examination"}
              </h1>
              <Badge tone="primary" className="hidden sm:inline-flex">
                {data.attempt.mode}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              Question {index + 1} of {questions.length} · {answeredCount} answered
              {flaggedCount > 0 ? ` · ${flaggedCount} flagged` : ""}
              {saving ? " · saving…" : ""}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              className={cn(
                "flex items-center gap-1.5 rounded-control border px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums",
                timeDanger
                  ? "border-danger/40 bg-danger-soft text-danger"
                  : timeCritical
                    ? "border-warning/40 bg-warning-soft text-warning"
                    : "border-line bg-surface text-ink",
              )}
              role="timer"
              aria-label="Time remaining"
              aria-live="off"
            >
              {formatDuration(remaining ?? 0)}
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="lg:hidden"
              onClick={() => setPaletteOpen(true)}
              icon={<Grid3x3 className="h-4 w-4" />}
            >
              <span className="hidden sm:inline">Palette</span>
            </Button>
            <Button size="sm" onClick={() => setConfirmSubmit(true)} variant="danger">
              <Send className="h-4 w-4" aria-hidden />
              Submit
            </Button>
          </div>
        </div>

        <ProgressBar
          value={(answeredCount / Math.max(1, questions.length)) * 100}
          className="mt-2.5"
          label="Answered questions"
        />
      </header>

      {saveError ? (
        <div className="mb-3">
          <Alert onDismiss={() => setSaveError(null)}>{saveError}</Alert>
        </div>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[1fr_260px]">
        {/* ------------------------------------------------------------ paper */}
        <section className="min-w-0" aria-label="Current question">
          <article className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">Q{index + 1}</Badge>
              <Badge tone="secondary">{current.subjectName}</Badge>
              {current.topicName ? <Badge tone="neutral">{current.topicName}</Badge> : null}
              <Badge
                tone={
                  current.difficulty === "easy"
                    ? "success"
                    : current.difficulty === "hard"
                      ? "danger"
                      : "warning"
                }
              >
                {current.difficulty}
              </Badge>
              {current.year ? (
                <span className="ml-auto text-[0.6875rem] text-ink-muted">
                  {current.source ?? ""} {current.year}
                </span>
              ) : null}
            </div>

            <h2 className="mt-4 text-[1.0625rem] font-medium leading-relaxed"><RichText text={current.stem} /></h2>

            <ul className="mt-5 space-y-2.5" role="radiogroup" aria-label="Answer options">
              {current.options.map((opt) => {
                const selected = selections[current.id] === opt.id;
                return (
                  <li key={opt.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => choose(opt.id)}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-control border px-4 py-3 text-left transition-all",
                        selected
                          ? "border-primary bg-primary-soft shadow-[0_0_0_1px_var(--color-primary)]"
                          : "border-line bg-surface hover:border-line-strong hover:bg-canvas",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[0.75rem] font-bold",
                          selected
                            ? "border-primary bg-primary text-white"
                            : "border-line-strong bg-surface text-ink-muted",
                        )}
                        aria-hidden
                      >
                        {opt.label}
                      </span>
                      <span className={cn("text-sm leading-relaxed", selected ? "text-ink" : "text-ink-muted")}>
                        <RichText text={opt.text} />
                      </span>
                      {selected ? (
                        <CheckCircle2 className="ml-auto mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => toggleFlag(current.id)}
                  aria-pressed={flags.has(current.id)}
                  icon={
                    <Flag
                      className={cn("h-4 w-4", flags.has(current.id) ? "fill-warning text-warning" : "")}
                    />
                  }
                >
                  {flags.has(current.id) ? "Flagged" : "Flag for review"}
                </Button>
                {selections[current.id] ? (
                  <Button variant="ghost" size="sm" onClick={clearAnswer}>
                    Clear
                  </Button>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => goTo(index - 1)}
                  disabled={index === 0}
                  icon={<ChevronLeft className="h-4 w-4" />}
                >
                  Previous
                </Button>
                {isLast ? (
                  <Button size="sm" onClick={() => setConfirmSubmit(true)} variant="danger">
                    Finish & submit
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => goTo(index + 1)}>
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </article>

          {/* keyboard hint */}
          <p className="mt-3 hidden text-center text-[0.6875rem] text-ink-muted lg:block">
            Tip: click an option to answer — it saves instantly. Use the palette to jump between questions.
          </p>
        </section>

        {/* ---------------------------------------------------------- palette */}
        <aside className="hidden lg:block" aria-label="Question palette">
          <div className="sticky top-40 rounded-card border border-line bg-surface p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[0.8125rem] font-semibold uppercase tracking-wider text-ink-muted">
                Questions
              </h3>
              <span className="text-xs tabular-nums text-ink-muted">
                {answeredCount}/{questions.length}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-6 gap-1.5">
              {questions.map((q, i) => {
                const answered = Boolean(selections[q.id]);
                const flagged = flags.has(q.id);
                const active = i === index;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => goTo(i)}
                    aria-label={`Question ${i + 1}${answered ? ", answered" : ", unanswered"}${flagged ? ", flagged" : ""}`}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "relative flex h-8 items-center justify-center rounded-md border text-[0.6875rem] font-semibold tabular-nums transition-all",
                      active
                        ? "border-primary bg-primary text-white"
                        : flagged
                          ? "border-warning bg-warning-soft text-warning"
                          : answered
                            ? "border-primary/30 bg-primary-soft text-primary"
                            : "border-line bg-surface text-ink-muted hover:border-line-strong",
                    )}
                  >
                    {i + 1}
                    {flagged && !active ? (
                      <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-warning" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <ul className="mt-4 space-y-1.5 text-[0.6875rem] text-ink-muted">
              <li className="flex items-center gap-2">
                <span className="h-3.5 w-3.5 rounded border border-primary/30 bg-primary-soft" aria-hidden />
                Answered
              </li>
              <li className="flex items-center gap-2">
                <span className="h-3.5 w-3.5 rounded border border-line bg-surface" aria-hidden />
                Unanswered
              </li>
              <li className="flex items-center gap-2">
                <span className="h-3.5 w-3.5 rounded border border-warning bg-warning-soft" aria-hidden />
                Flagged
              </li>
            </ul>

            <Button className="mt-4 w-full" variant="danger" size="sm" onClick={() => setConfirmSubmit(true)}>
              <Send className="h-4 w-4" aria-hidden />
              Submit paper
            </Button>
          </div>
        </aside>
      </div>

      {/* --------------------------------------------------- mobile palette */}
      {paletteOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Question palette">
          <div className="absolute inset-0 bg-dark/45" onClick={() => setPaletteOpen(false)} aria-hidden />
          <div className="absolute inset-x-0 bottom-0 max-h-[75vh] overflow-y-auto rounded-t-card bg-surface p-5 pb-8 shadow-pop scroll-thin">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">
                Questions · {answeredCount}/{questions.length}
              </h2>
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="rounded-lg p-2 text-ink-muted hover:bg-canvas"
                aria-label="Close palette"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-6 gap-2">
              {questions.map((q, i) => {
                const answered = Boolean(selections[q.id]);
                const flagged = flags.has(q.id);
                const active = i === index;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => goTo(i)}
                    className={cn(
                      "flex h-11 items-center justify-center rounded-lg border text-sm font-semibold tabular-nums",
                      active
                        ? "border-primary bg-primary text-white"
                        : flagged
                          ? "border-warning bg-warning-soft text-warning"
                          : answered
                            ? "border-primary/30 bg-primary-soft text-primary"
                            : "border-line bg-surface text-ink-muted",
                    )}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
            <Button className="mt-5 w-full" variant="secondary" onClick={() => setPaletteOpen(false)}>
              Keep answering
            </Button>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------ submit modal */}
      <Modal
        open={confirmSubmit}
        onClose={() => setConfirmSubmit(false)}
        title="Submit your paper?"
        description="You can no longer change answers after submitting."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmSubmit(false)} disabled={submitting}>
              Keep working
            </Button>
            <Button variant="danger" onClick={doSubmit} loading={submitting}>
              <Send className="h-4 w-4" aria-hidden />
              Submit now
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-control border border-line bg-canvas py-3">
              <p className="text-lg font-semibold tabular-nums text-success">{answeredCount}</p>
              <p className="text-[0.6875rem] text-ink-muted">Answered</p>
            </div>
            <div className="rounded-control border border-line bg-canvas py-3">
              <p className="text-lg font-semibold tabular-nums text-warning">
                {questions.length - answeredCount}
              </p>
              <p className="text-[0.6875rem] text-ink-muted">Unanswered</p>
            </div>
            <div className="rounded-control border border-line bg-canvas py-3">
              <p className="text-lg font-semibold tabular-nums text-ink">{flaggedCount}</p>
              <p className="text-[0.6875rem] text-ink-muted">Flagged</p>
            </div>
          </div>

          {questions.length - answeredCount > 0 ? (
            <div className="flex items-start gap-2 rounded-control border border-warning/25 bg-warning-soft px-3.5 py-3 text-sm text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <p>
                You still have <strong>{questions.length - answeredCount}</strong> unanswered question
                {questions.length - answeredCount === 1 ? "" : "s"}. Skipped questions are marked as
                incorrect.
              </p>
            </div>
          ) : null}

          <p className="text-sm text-ink-muted">
            Time remaining: <strong className="tabular-nums text-ink">{formatDuration(remaining ?? 0)}</strong>
          </p>
        </div>
      </Modal>
    </div>
  );
}
