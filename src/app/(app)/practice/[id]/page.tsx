import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { AiPracticeRunner, type AiPracticeSet, type AiPracticeQuestion } from "@/components/ai-practice-runner";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = { title: "AI practice" };

/** The AI practice runner page — owner-only, resumable mid-set. */
export default async function PracticePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;

  const set = await queryOne<{
    id: string;
    year: number | null;
    total: number;
    answered: number;
    correct: number;
    status: string;
    exam_name: string;
    subject_name: string;
    exam_slug: string | null;
    subject_slug: string | null;
  }>(
    `SELECT s.id, s.year, s.total, s.answered, s.correct, s.status,
            e.name AS exam_name, sub.name AS subject_name,
            e.slug AS exam_slug, sub.slug AS subject_slug
       FROM ai_practice_sets s
       LEFT JOIN examinations e ON e.id = s.exam_id
       LEFT JOIN subjects sub ON sub.id = s.subject_id
      WHERE s.id = ?1 AND s.user_id = ?2`,
    [id, user.id],
  );
  if (!set) notFound();

  const questions = await query<{
    id: string;
    position: number;
    stem: string;
    options: { label: string; text: string }[];
    answered_label: string | null;
    is_correct: number | null;
    correct_label: string;
    explanation: string | null;
  }>(
    `SELECT id, position, stem, options, answered_label, is_correct, correct_label, explanation
       FROM ai_practice_questions WHERE set_id = ?1 ORDER BY position`,
    [id],
  );

  const meta: AiPracticeSet = {
    id: set.id,
    examName: set.exam_name ?? "Exam",
    subjectName: set.subject_name ?? "Subject",
    examSlug: set.exam_slug,
    subjectSlug: set.subject_slug,
    year: set.year,
    total: set.total,
    answered: set.answered,
    correct: set.correct,
    status: set.status,
  };
  const items: AiPracticeQuestion[] = questions.map((q) => ({
    id: q.id,
    position: q.position,
    stem: q.stem,
    options: q.options,
    answeredLabel: q.answered_label,
    correctLabel: q.answered_label ? q.correct_label : null,
    isCorrect: q.answered_label ? Boolean(q.is_correct) : null,
    explanation: q.answered_label ? q.explanation : null,
  }));

  return (
    <div className="py-6">
      <AiPracticeRunner set={meta} questions={items} />
    </div>
  );
}
