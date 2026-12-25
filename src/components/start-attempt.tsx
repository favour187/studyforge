"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Modal, Button, Badge, Alert, Field, Input } from "@/components/ui";
import { cn } from "@/lib/utils";
import { Timer, Zap, Repeat, Rocket, Sparkles } from "lucide-react";

type Exam = { id: string; slug: string; name: string; duration_minutes: number; default_question_count: number };
type Subject = { id: string; name: string; colour: string; question_count?: number; is_compulsory: boolean };

/** The next real exam cycle — AI predicted sets target it. */
function nextExamYear(): number {
  const now = new Date();
  return now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
}
const PREDICTED_YEAR = nextExamYear();

const MODES = [
  { id: "cbt", label: "Timed CBT", note: "Exam conditions, countdown, auto-submit", icon: Timer },
  { id: "practice", label: "Practice", note: "Extra time, learn as you go", icon: Repeat },
  { id: "mock", label: "Mock exam", note: "Full length, strict marking", icon: Rocket },
  { id: "ai", label: "AI predicted", note: `Brand-new questions for the ${PREDICTED_YEAR} paper`, icon: Sparkles },
] as const;


export function StartAttemptModal({
  open,
  onClose,
  exam,
  subjects,
  presetSubjectId,
}: {
  open: boolean;
  onClose: () => void;
  exam: Exam;
  subjects: Subject[];
  presetSubjectId?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = React.useState<(typeof MODES)[number]["id"]>("cbt");
  const [selected, setSelected] = React.useState<string[]>(
    presetSubjectId ? [presetSubjectId] : subjects.filter((s) => s.is_compulsory).map((s) => s.id),
  );
  const [count, setCount] = React.useState(
    Math.min(exam.default_question_count, 50),
  );
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setSelected(presetSubjectId ? [presetSubjectId] : subjects.filter((s) => s.is_compulsory).map((s) => s.id));
  }, [open, presetSubjectId, subjects]);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }

  const available = selected.reduce(
    (sum, id) => sum + (subjects.find((s) => s.id === id)?.question_count ?? 0),
    0,
  );

  // The official UTME structure: 60 questions in Use of English (compulsory)
  // + 40 in each other subject — 180 in the real paper. Selecting English
  // plus three subjects therefore suggests the real thing.
  const paperCount = React.useMemo(() => {
    if (exam.slug === "jamb") {
      return selected.reduce((sum, id) => {
        const s = subjects.find((x) => x.id === id);
        return sum + (s && /english/i.test(s.name) && !/literature/i.test(s.name) ? 60 : 40);
      }, 0);
    }
    return exam.default_question_count;
  }, [selected, subjects, exam]);

  React.useEffect(() => {
    if (mode === "ai") return;
    const cap = Math.max(5, Math.min(200, available || 5));
    setCount((prev) => (prev === paperCount ? prev : Math.max(5, Math.min(paperCount, cap))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperCount]);

  // Time preview with the same pacing the server applies: JAMB is 40
  // seconds per question, other papers about a minute.
  const perQuestionSec = exam.slug === "jamb" ? 40 : exam.slug === "post-utme" ? 45 : 60;
  const scaledMin = Math.max(5, Math.round((Math.min(count, 200) * perQuestionSec) / 60));

  async function start() {
    setLoading(true);
    setError(null);
    try {
      if (mode === "ai") {
        const res = await fetch("/api/practice/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            examId: exam.id,
            subjectId: selected[0],
            count: Math.min(count, 60),
            year: PREDICTED_YEAR,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { setId?: string; error?: string };
        if (!res.ok || !data.setId) {
          setError(data.error ?? "The AI could not write questions just now — try again.");
          setLoading(false);
          return;
        }
        router.push(`/practice/${data.setId}`);
        return;
      }
      const res = await fetch("/api/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examId: exam.id,
          mode,
          subjectIds: selected,
          questionCount: count,
          shuffle: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not start the session.");
        setLoading(false);
        return;
      }
      router.push(`/cbt/${data.attemptId}`);
    } catch {
      setError("Network problem — check your connection and try again.");
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Start a session — ${exam.name}`}
      description={`Real ${exam.name} timing · automatic marking · instant breakdown`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={start} loading={loading} disabled={selected.length === 0}>
            {mode === "ai" ? (
              <Sparkles className="h-4 w-4" aria-hidden />
            ) : (
              <Zap className="h-4 w-4" aria-hidden />
            )}
            {mode === "ai" ? `Write my ${Math.min(count, 60)} questions` : `Start ${count} questions`}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}

        <fieldset>
          <legend className="label">Mode</legend>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {MODES.map((m) => {
              const active = mode === m.id;
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  aria-pressed={active}
                  className={cn(
                    "rounded-control border px-3 py-3 text-left transition-all",
                    active ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-line-strong",
                  )}
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <Icon className={cn("h-4 w-4", active ? "text-primary" : "text-ink-muted")} aria-hidden />
                    {m.label}
                  </span>
                  <span className="mt-1 block text-[0.6875rem] leading-snug text-ink-muted">{m.note}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="label">
            Subjects {selected.length > 0 && <span className="text-ink-faint">({selected.length} selected)</span>}
          </legend>
          <div className="flex flex-wrap gap-2">
            {subjects.map((s) => {
              const active = selected.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggle(s.id)}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all",
                    active ? "border-transparent text-white" : "border-line-strong bg-surface text-ink-muted hover:text-ink",
                  )}
                  style={active ? { background: s.colour } : undefined}
                >
                  {s.name}
                  <span className={cn("tabular-nums", active ? "text-white/80" : "text-ink-faint")}>
                    {s.question_count}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
          <Field
            label="Number of questions"
            htmlFor="count"
            hint={
              mode === "ai"
                ? `AI writes up to 60 brand-new ${PREDICTED_YEAR} questions — a full paper`
                : count === 180 && exam.slug === "jamb"
                  ? "180 questions — the full real UTME paper"
                  : available > 0
                    ? `${available} questions available in your selection`
                    : "Select at least one subject"
            }
          >
            <Input
              id="count"
              type="number"
              min={5}
              max={mode === "ai" ? 60 : Math.max(5, Math.min(200, available || 5))}
              value={mode === "ai" ? Math.min(count, 60) : count}
              onChange={(e) => setCount(Number(e.target.value) || 5)}
            />
          </Field>
          <div className="flex items-end">
            <div className="w-full rounded-control border border-line bg-canvas px-3.5 py-2.5">
              <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                Time limit
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold">
                {mode === "ai" ? (
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden />
                ) : (
                  <Timer className="h-4 w-4 text-primary" aria-hidden />
                )}
                {mode === "ai"
                  ? `Studied on real ${PREDICTED_YEAR - 1} papers, labelled AI`
                  : mode === "practice"
                    ? `~${Math.min(Math.round(scaledMin * 1.5) + 5, Math.max(exam.duration_minutes, scaledMin))} minutes (extra time)`
                    : mode === "mock"
                      ? `${exam.duration_minutes} minutes (full paper)`
                      : `~${Math.min(scaledMin, exam.duration_minutes)} minutes`}
                <Badge tone="neutral">{mode === "ai" ? `${Math.min(count, 60)} Qs` : `${count} Qs`}</Badge>
              </p>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
