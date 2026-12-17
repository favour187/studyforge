"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Modal, Button, Badge, Alert, Field, Input } from "@/components/ui";
import { cn } from "@/lib/utils";
import { Timer, Zap, Repeat, Rocket } from "lucide-react";

type Exam = { id: string; slug: string; name: string; duration_minutes: number; default_question_count: number };
type Subject = { id: string; name: string; colour: string; question_count?: number; is_compulsory: boolean };

const MODES = [
  { id: "cbt", label: "Timed CBT", note: "Exam conditions, countdown, auto-submit", icon: Timer },
  { id: "practice", label: "Practice", note: "Extra time, learn as you go", icon: Repeat },
  { id: "mock", label: "Mock exam", note: "Full length, strict marking", icon: Rocket },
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

  async function start() {
    setLoading(true);
    setError(null);
    try {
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
      description={`${exam.duration_minutes} minutes · automatic marking · instant breakdown`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={start} loading={loading} disabled={selected.length === 0}>
            <Zap className="h-4 w-4" aria-hidden />
            Start {count} questions
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}

        <fieldset>
          <legend className="label">Mode</legend>
          <div className="grid gap-2 sm:grid-cols-3">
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

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Number of questions"
            htmlFor="count"
            hint={available > 0 ? `${available} questions available in your selection` : "Select at least one subject"}
          >
            <Input
              id="count"
              type="number"
              min={5}
              max={Math.max(5, Math.min(200, available || 5))}
              value={count}
              onChange={(e) => setCount(Number(e.target.value) || 5)}
            />
          </Field>
          <div className="flex items-end">
            <div className="w-full rounded-control border border-line bg-canvas px-3.5 py-2.5">
              <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                Time limit
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold">
                <Timer className="h-4 w-4 text-primary" aria-hidden />
                {mode === "practice"
                  ? `${Math.max(exam.duration_minutes, 60)} minutes`
                  : `${exam.duration_minutes} minutes`}
                <Badge tone="neutral">{count} Qs</Badge>
              </p>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
