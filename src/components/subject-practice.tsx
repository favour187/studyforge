"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, ProgressBar, Alert, Modal } from "@/components/ui";
import { StartAttemptModal } from "@/components/start-attempt";
import { Play, Layers, Bookmark, CheckCircle2, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

type Exam = { id: string; slug: string; name: string; duration_minutes: number; default_question_count: number };
type Subject = {
  id: string;
  slug: string;
  name: string;
  colour: string;
  question_count?: number;
  is_compulsory: boolean;
  /** e.g. "2016–2026" — real year coverage of this subject's bank. */
  years?: string | null;
};

/**
 * The exam year students are currently preparing for: the boards hold their
 * papers by June, so from July the target becomes next year's exam.
 * Recomputed at every load — the "AI predicted {year}" labels and style-year
 * list roll over automatically each cycle.
 */
function nextExamYear(): number {
  const now = new Date();
  return now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
}
const PREDICTED_YEAR = nextExamYear();

/** Style-year choices for the AI generator (most recent real papers first). */
const YEARS = Array.from({ length: 11 }, (_, i) => PREDICTED_YEAR - 1 - i);
type Topic = {
  id: string;
  name: string;
  question_count?: number;
  answered_count?: number;
  correct_count?: number;
};

export function SubjectPracticePanel({
  exam,
  subject,
  topics,
}: {
  exam: Exam;
  subject: Subject;
  topics: Topic[];
}) {
  const [open, setOpen] = React.useState(false);
  const [bookmarking, setBookmarking] = React.useState(false);
  const [bookmarked, setBookmarked] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [aiOpen, setAiOpen] = React.useState(false);
  const [aiCount, setAiCount] = React.useState(8);
  const [aiYear, setAiYear] = React.useState<number | "auto">(PREDICTED_YEAR);
  const [generating, setGenerating] = React.useState(false);
  const router = useRouter();

  async function generateAiSet() {
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch("/api/practice/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          examId: exam.id,
          subjectId: subject.id,
          count: aiCount,
          ...(aiYear === "auto" ? {} : { year: aiYear }),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { setId?: string; error?: string };
      if (!res.ok || !data.setId) {
        setError(data.error ?? "The AI could not write questions just now — try again.");
        setGenerating(false);
        return;
      }
      router.push(`/practice/${data.setId}`);
    } catch {
      setError("Network problem — check your connection and try again.");
      setGenerating(false);
    }
  }

  async function bookmarkWeakQuestions() {
    setBookmarking(true);
    setError(null);
    try {
      const res = await fetch("/api/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId: subject.id, mode: "weak" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not bookmark questions.");
        setBookmarking(false);
        return;
      }
      setBookmarked(true);
      setBookmarking(false);
    } catch {
      setError("Network problem — try again.");
      setBookmarking(false);
    }
  }

  return (
    <div className="mt-6">
      {error ? (
        <div className="mb-4">
          <Alert onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Practice by topic</h2>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setOpen(true)}>
            <Play className="h-4 w-4" aria-hidden />
            Practice past questions
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAiOpen(true)}>
            <Sparkles className="h-4 w-4" aria-hidden />
            AI predicted {PREDICTED_YEAR} questions
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={bookmarkWeakQuestions}
            loading={bookmarking}
            disabled={bookmarked}
          >
            {bookmarked ? (
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
            ) : (
              <Bookmark className="h-4 w-4" aria-hidden />
            )}
            {bookmarked ? "Bookmarked" : "Bookmark weak questions"}
          </Button>
        </div>
      </div>

      <div className="mt-3 overflow-hidden rounded-card border border-line bg-surface">
        {topics.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-muted">No topics published for this subject yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {topics.map((t) => {
              const total = t.question_count ?? 0;
              const done = t.answered_count ?? 0;
              const correct = t.correct_count ?? 0;
              const coverage = total > 0 ? (done / total) * 100 : 0;
              const acc = done > 0 ? Math.round((correct / done) * 100) : null;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="flex w-full items-center gap-4 px-4 py-3.5 text-left transition-colors hover:bg-canvas"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-secondary">
                      <Layers className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{t.name}</span>
                        <Badge tone="neutral">{t.question_count} Qs</Badge>
                      </span>
                      <span className="mt-1.5 block max-w-xs">
                        <ProgressBar
                          value={coverage}
                          tone={acc !== null && acc >= 70 ? "success" : acc !== null && acc < 50 ? "danger" : "primary"}
                        />
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span
                        className={cn(
                          "block text-sm font-semibold tabular-nums",
                          acc === null ? "text-ink-faint" : acc >= 70 ? "text-success" : acc >= 50 ? "text-warning" : "text-danger",
                        )}
                      >
                        {acc === null ? "—" : `${acc}%`}
                      </span>
                      <span className="block text-[0.6875rem] text-ink-muted">
                        {t.answered_count}/{t.question_count} done
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="mt-3 text-xs text-ink-muted">
        Topic practice pulls questions from this topic first, then fills the rest from the subject.
      </p>

      <StartAttemptModal
        open={open}
        onClose={() => setOpen(false)}
        exam={exam}
        subjects={[subject]}
        presetSubjectId={subject.id}
      />

      <Modal open={aiOpen} onClose={() => setAiOpen(false)} title={`AI predicted ${PREDICTED_YEAR} practice set`}>
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-muted">
            StudyForge AI writes brand-new questions targeting the {PREDICTED_YEAR} {exam.name} paper —
            matched difficulty, same syllabus, current prescribed texts, every answer explained. Styled
            on real {subject.name} past questions{subject.years ? ` (${subject.years})` : ""} so it feels
            like the actual exam. Always labelled AI-generated; the real bank stays untouched.
          </p>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-medium">Questions</span>
              <select
                value={aiCount}
                onChange={(e) => setAiCount(Number(e.target.value))}
                className="field mt-1.5"
                aria-label="Number of questions"
              >
                {[5, 8, 10, 15].map((n) => (
                  <option key={n} value={n}>
                    {n} questions
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium">Style it on</span>
              <select
                value={String(aiYear)}
                onChange={(e) => setAiYear(e.target.value === "auto" ? "auto" : Number(e.target.value))}
                className="field mt-1.5"
                aria-label="Year to style questions on"
              >
                <option value={PREDICTED_YEAR}>{PREDICTED_YEAR} paper (predicted — next exam)</option>
                <option value="auto">Most recent real paper</option>
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y} paper
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Button onClick={generateAiSet} loading={generating} className="w-full" size="lg">
            <Sparkles className="h-4 w-4" aria-hidden />
            {generating
              ? "Writing your questions…"
              : aiYear === PREDICTED_YEAR
                ? `Write my ${PREDICTED_YEAR} questions`
                : "Generate practice set"}
          </Button>
          <p className="text-xs text-ink-faint">
            Predicted {PREDICTED_YEAR} sets target the {PREDICTED_YEAR} syllabus and current prescribed
            texts — e.g. JAMB English includes questions on the current reading text. AI questions are
            practice material, not real past questions; nothing replaces drilling the actual papers.
          </p>
        </div>
      </Modal>
    </div>
  );
}
