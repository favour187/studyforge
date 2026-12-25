import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { loadResult, loadReview, type AttemptRow } from "@/lib/attempts";
import { ResultClient } from "@/components/result-view";
import { parseDbTime } from "@/lib/utils";
import { ButtonLink, Badge } from "@/components/ui";
import { ArrowLeft, RotateCcw } from "lucide-react";

export const metadata: Metadata = { title: "Result" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ResultPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params;
  const user = (await getCurrentUser())!;
  const attempt = await queryOne<AttemptRow>(
    `SELECT * FROM exam_attempts WHERE id = ?1 AND user_id = ?2`,
    [attemptId, user.id],
  );
  if (!attempt) notFound();
  if (attempt.status !== "submitted") {
    // Not finished yet — send them back into the paper
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-xl font-semibold">This attempt is still in progress</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Finish the paper before viewing results.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <ButtonLink href={`/cbt/${attemptId}`}>Resume attempt</ButtonLink>
          <ButtonLink href="/exams" variant="secondary">
            Back to exams
          </ButtonLink>
        </div>
      </div>
    );
  }

  const exam = await queryOne<{ name: string; slug: string; passing_score: number; duration_minutes: number }>(
    `SELECT name, slug, passing_score, duration_minutes FROM examinations WHERE id = ?1`,
    [attempt.exam_id],
  );
  const [result, review] = await Promise.all([
    loadResult(user.id, attemptId),
    loadReview(user.id, attemptId),
  ]);

  const previousBest = await queryOne<{ best: number }>(
    `SELECT COALESCE(MAX(score_percent), 0) AS best
       FROM exam_attempts
      WHERE user_id = ?1 AND exam_id = ?2 AND status = 'submitted' AND id <> ?3`,
    [user.id, attempt.exam_id, attemptId],
  );

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/exams"
          className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Exams & Practice
        </Link>
        <div className="flex items-center gap-2">
          <Badge tone={result.passed ? "success" : "danger"}>
            {result.passed ? "Passed" : "Below pass mark"}
          </Badge>
          <ButtonLink href={`/exams/${exam?.slug ?? "jamb"}`} variant="secondary" size="sm" icon={<RotateCcw className="h-4 w-4" />}>
            Try another set
          </ButtonLink>
        </div>
      </div>

      <ResultClient
        examName={exam?.name ?? "Examination"}
        attemptId={attemptId}
        submittedAt={parseDbTime(attempt.submitted_at)?.toISOString() ?? null}
        result={{
          ...result,
          timeUsedSeconds: result.timeUsedSeconds ?? 0,
        }}
        review={review.map((q) => ({
          id: q.id,
          stem: q.stem,
          subjectName: q.subjectName,
          topicName: q.topicName,
          difficulty: q.difficulty,
          explanation: q.explanation ?? null,
          hint: q.hint ?? null,
          options: q.options.map((o) => ({ id: o.id, label: o.label, text: o.text })),
          selectedOptionId: (q as { selectedOptionId?: string | null }).selectedOptionId ?? null,
          isCorrect: (q as { isCorrect?: boolean | null }).isCorrect ?? null,
          correctOptionIds: (q as { correctOptionIds?: string[] }).correctOptionIds ?? [],
        }))}
        passScore={exam?.passing_score ?? 50}
        previousBest={previousBest?.best ?? null}
        durationMinutes={exam?.duration_minutes ?? 0}
      />
    </div>
  );
}
