"use client";

import * as React from "react";
import { Badge, Button, ProgressBar, Alert } from "@/components/ui";
import { StartAttemptModal } from "@/components/start-attempt";
import { Play, Layers, Bookmark, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Exam = { id: string; slug: string; name: string; duration_minutes: number; default_question_count: number };
type Subject = { id: string; slug: string; name: string; colour: string; question_count?: number; is_compulsory: boolean };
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
            Start mixed practice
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
    </div>
  );
}
