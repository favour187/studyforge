"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button, Alert, ProgressBar, Badge } from "@/components/ui";
import { cn } from "@/lib/utils";
import { Check, ArrowRight, ArrowLeft, Loader2 } from "lucide-react";

const TRACKS: { id: string; label: string; note: string }[] = [
  { id: "JAMB", label: "JAMB / UTME", note: "University admission" },
  { id: "WAEC", label: "WAEC", note: "West African secondary certificate" },
  { id: "NECO", label: "NECO", note: "National examinations council" },
  { id: "NABTEB", label: "NABTEB", note: "Technical & vocational" },
  { id: "IJMB", label: "IJMB", note: "A-level direct entry" },
  { id: "JUPEB", label: "JUPEB", note: "A-level direct entry" },
  { id: "POST_UTME", label: "Post-UTME", note: "University screening" },
  { id: "OTHER", label: "Something else", note: "General preparation" },
];

const LEVELS = ["JSS1–JSS3", "SS1", "SS2", "SS3", "Graduate / Working", "Other"];

type Exam = { id: string; slug: string; name: string; board: string; colour: string; question_count: number };
type Subject = { id: string; name: string; slug: string; colour: string; question_count: number; is_compulsory: boolean };

export function OnboardingFlow({ displayName }: { displayName: string }) {
  const router = useRouter();
  const [step, setStep] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [tracks, setTracks] = React.useState<string[]>([]);
  const [level, setLevel] = React.useState<string | null>(null);
  const [exams, setExams] = React.useState<Exam[]>([]);
  const [examIds, setExamIds] = React.useState<string[]>([]);
  const [subjects, setSubjects] = React.useState<Subject[]>([]);
  const [selectedSubjects, setSelectedSubjects] = React.useState<string[]>([]);
  const [goals, setGoals] = React.useState<string[]>([]);
  const [goalDraft, setGoalDraft] = React.useState("");

  const totalSteps = 4;

  // Load exams for every track the student picked (they can pick several)
  React.useEffect(() => {
    if (tracks.length === 0) {
      setExams([]);
      setExamIds([]);
      return;
    }
    let cancelled = false;
    fetch("/api/exams")
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const wanted = new Set(tracks);
        const list: Exam[] = (d.exams ?? []).filter(
          (e: Exam) => wanted.has(e.board.toUpperCase()) || (wanted.has("OTHER") && e.board === "OTHER"),
        );
        const fallback = list.length ? list : (d.exams ?? []);
        setExams(fallback);
        // drop selections that are no longer on screen, keep the rest
        setExamIds((prev) => prev.filter((id) => fallback.some((e: Exam) => e.id === id)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tracks]);

  // Subjects are the union of every selected exam (a student preparing for
  // JAMB + Post-UTME sees both question banks)
  React.useEffect(() => {
    if (examIds.length === 0) {
      setSubjects([]);
      setSelectedSubjects([]);
      return;
    }
    let cancelled = false;
    setSubjects([]);
    setSelectedSubjects([]);
    Promise.all(
      examIds.map((id) =>
        fetch(`/api/subjects?examId=${id}`)
          .then((r) => r.json())
          .catch(() => ({ subjects: [] as Subject[] })),
      ),
    )
      .then((results) => {
        if (cancelled) return;
        const map = new Map<string, Subject>();
        for (const d of results) for (const s of (d.subjects ?? []) as Subject[]) map.set(s.id, s);
        const list = [...map.values()];
        setSubjects(list);
        setSelectedSubjects(list.filter((s) => s.is_compulsory).map((s) => s.id));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [examIds]);

  function toggleTrack(id: string) {
    setTracks((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
  }

  function toggleExam(id: string) {
    setExamIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSubject(id: string) {
    setSelectedSubjects((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
    );
  }

  function addGoal() {
    const g = goalDraft.trim();
    if (!g || goals.length >= 5 || goals.includes(g)) return;
    setGoals([...goals, g]);
    setGoalDraft("");
  }

  async function finish() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          examTrack: tracks[0] ?? "OTHER",
          examIds,
          academicLevel: level,
          subjects: selectedSubjects,
          goals,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not save your setup. Please try again.");
        setSubmitting(false);
        return;
      }
      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("Network problem — check your connection and try again.");
      setSubmitting(false);
    }
  }

  const canNext =
    (step === 0 && tracks.length > 0) ||
    (step === 1 && examIds.length > 0) ||
    (step === 2 && selectedSubjects.length > 0) ||
    step === 3;

  return (
    <div className="animate-slide-up">
      <div className="mb-8">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              Step {step + 1} of {totalSteps}
            </p>
            <h1 className="mt-1.5 text-2xl font-semibold">
              {[
                "What are you preparing for?",
                "Choose your exams",
                "Your subjects",
                "Goals & level",
              ][step]}
            </h1>
            <p className="mt-1.5 text-sm text-ink-muted">
              {[
                `Welcome${displayName ? `, ${displayName.split(" ")[0]}` : ""}. Pick as many as you like — this shapes your dashboard and practice sets.`,
                "Preparing for more than one? Select every exam you're sitting.",
                "Pick at least one — you can change these later.",
                "Optional, but it sharpens your recommendations.",
              ][step]}
            </p>
          </div>
        </div>
        <ProgressBar value={((step + 1) / totalSteps) * 100} className="mt-5" label="Onboarding progress" />
      </div>

      {error ? (
        <div className="mb-5">
          <Alert onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}

      {/* Step 1 — track */}
      {step === 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-2">
          {TRACKS.map((t) => {
            const active = tracks.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleTrack(t.id)}
                aria-pressed={active}
                className={cn(
                  "flex items-center justify-between rounded-card border px-4 py-3.5 text-left transition-all",
                  active
                    ? "border-primary bg-primary-soft shadow-[0_0_0_1px_var(--color-primary)]"
                    : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <span>
                  <span className="block text-sm font-semibold">{t.label}</span>
                  <span className="mt-0.5 block text-xs text-ink-muted">{t.note}</span>
                </span>
                <span
                  className={cn(
                    "flex h-5 w-5 items-center justify-center rounded-full border",
                    active ? "border-primary bg-primary text-white" : "border-line-strong",
                  )}
                >
                  {active && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Step 2 — exam version */}
      {step === 1 && (
        <div className="space-y-4">
          {exams.length === 0 ? (
            <div className="flex items-center gap-2 rounded-card border border-line bg-surface px-4 py-6 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Loading available examinations…
            </div>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-2">
              {exams.map((e) => {
                const active = examIds.includes(e.id);
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => toggleExam(e.id)}
                    aria-pressed={active}
                    className={cn(
                      "rounded-card border px-4 py-3.5 text-left transition-all",
                      active
                        ? "border-primary bg-primary-soft shadow-[0_0_0_1px_var(--color-primary)]"
                        : "border-line bg-surface hover:border-line-strong",
                    )}
                  >
                    <span className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{e.name}</span>
                      <Badge tone={active ? "primary" : "neutral"}>{e.question_count} Qs</Badge>
                    </span>
                    <span className="mt-1 block text-xs text-ink-muted">{e.board} board</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Step 3 — subjects */}
      {step === 2 && (
        <div>
          {subjects.length === 0 ? (
            <div className="flex items-center gap-2 rounded-card border border-line bg-surface px-4 py-6 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Loading subjects…
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {subjects.map((s) => {
                  const active = selectedSubjects.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleSubject(s.id)}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-all",
                        active
                          ? "border-primary bg-primary text-white"
                          : "border-line-strong bg-surface text-ink-muted hover:text-ink",
                      )}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: active ? "#fff" : s.colour }}
                        aria-hidden
                      />
                      {s.name}
                      {s.is_compulsory ? (
                        <span className={cn("text-[0.625rem] uppercase", active ? "text-white/70" : "text-ink-faint")}>
                          core
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <p className="mt-4 text-xs text-ink-muted">
                {selectedSubjects.length} selected · minimum 1
              </p>
            </>
          )}
        </div>
      )}

      {/* Step 4 — level + goals */}
      {step === 3 && (
        <div className="space-y-6">
          <div>
            <p className="label">Where are you academically?</p>
            <div className="flex flex-wrap gap-2">
              {LEVELS.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLevel(l)}
                  aria-pressed={level === l}
                  className={cn(
                    "rounded-full border px-3.5 py-2 text-sm font-medium transition-all",
                    level === l
                      ? "border-secondary bg-secondary text-white"
                      : "border-line-strong bg-surface text-ink-muted hover:text-ink",
                  )}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label" htmlFor="goal">
              What are you aiming for? {goals.length > 0 && <span className="text-ink-faint">({5 - goals.length} left)</span>}
            </label>
            <div className="flex gap-2">
              <input
                id="goal"
                className="field"
                placeholder="e.g. Score 280+ in JAMB"
                value={goalDraft}
                maxLength={160}
                onChange={(e) => setGoalDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addGoal();
                  }
                }}
                disabled={goals.length >= 5}
              />
              <Button variant="secondary" type="button" onClick={addGoal} disabled={!goalDraft.trim() || goals.length >= 5}>
                Add
              </Button>
            </div>
            {goals.length > 0 && (
              <ul className="mt-3 space-y-2">
                {goals.map((g) => (
                  <li
                    key={g}
                    className="flex items-center justify-between rounded-control border border-line bg-surface px-3 py-2 text-sm"
                  >
                    <span>{g}</span>
                    <button
                      type="button"
                      onClick={() => setGoals(goals.filter((x) => x !== g))}
                      className="text-ink-muted hover:text-danger"
                      aria-label={`Remove goal: ${g}`}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* nav */}
      <div className="mt-9 flex items-center justify-between border-t border-line pt-5">
        <Button
          variant="ghost"
          type="button"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0}
          icon={<ArrowLeft className="h-4 w-4" />}
        >
          Back
        </Button>
        {step < totalSteps - 1 ? (
          <Button type="button" onClick={() => canNext && setStep((s) => s + 1)} disabled={!canNext}>
            Continue
            <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button type="button" onClick={finish} loading={submitting}>
            Finish setup
            {!submitting && <ArrowRight className="h-4 w-4" />}
          </Button>
        )}
      </div>
    </div>
  );
}
