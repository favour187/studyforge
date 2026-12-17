import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { Badge, EmptyState, ButtonLink } from "@/components/ui";
import { relativeTime } from "@/lib/utils";
import { Bookmark, Trash2, Sparkles } from "lucide-react";
import { BookmarkActions } from "@/components/bookmark-actions";

export const metadata: Metadata = { title: "Bookmarks" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function BookmarksPage() {
  const user = (await getCurrentUser())!;
  const rows = await query<{
    question_id: string;
    stem: string;
    difficulty: string;
    subject_name: string;
    topic_name: string | null;
    exam_slug: string;
    created_at: Date;
    correct_label: string | null;
    correct_text: string | null;
  }>(
    `SELECT b.question_id, q.stem, q.difficulty, s.name AS subject_name,
            t.name AS topic_name, e.slug AS exam_slug, b.created_at,
            (SELECT o.label FROM question_options o WHERE o.question_id = q.id AND o.is_correct LIMIT 1) AS correct_label,
            (SELECT o.text FROM question_options o WHERE o.question_id = q.id AND o.is_correct LIMIT 1) AS correct_text
       FROM bookmarks b
       JOIN questions q ON q.id = b.question_id
       JOIN subjects s ON s.id = q.subject_id
       JOIN examinations e ON e.id = q.exam_id
       LEFT JOIN topics t ON t.id = q.topic_id
      WHERE b.user_id = $1
      ORDER BY b.created_at DESC
      LIMIT 200`,
    [user.id],
  );

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Bookmarked questions</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Difficult questions you saved for another pass.
          </p>
        </div>
        <ButtonLink href="/tutor" variant="secondary" size="sm" icon={<Sparkles className="h-4 w-4" />}>
          Explain with AI
        </ButtonLink>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          className="mt-6"
          icon={<Bookmark className="h-5 w-5" />}
          title="No bookmarks yet"
          description="Flag tricky questions during review, or use 'Bookmark weak questions' on any subject page."
          action={
            <ButtonLink href="/exams" size="sm">
              Browse subjects
            </ButtonLink>
          }
        />
      ) : (
        <ul className="mt-6 space-y-3">
          {rows.map((b) => (
            <li key={b.question_id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="neutral">{b.subject_name}</Badge>
                {b.topic_name ? <Badge tone="secondary">{b.topic_name}</Badge> : null}
                <Badge
                  tone={b.difficulty === "easy" ? "success" : b.difficulty === "hard" ? "danger" : "warning"}
                >
                  {b.difficulty}
                </Badge>
                <span className="ml-auto text-[0.6875rem] text-ink-muted">
                  {relativeTime(b.created_at)}
                </span>
              </div>
              <p className="mt-2.5 text-sm font-medium leading-relaxed">{b.stem}</p>
              {b.correct_label ? (
                <p className="mt-2 rounded-control border border-success/30 bg-success-soft px-3 py-2 text-sm">
                  <span className="font-semibold text-success">Correct: {b.correct_label}.</span>{" "}
                  <span className="text-ink">{b.correct_text}</span>
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/tutor?questionId=${b.question_id}`} className="btn btn-secondary btn-sm">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  Explain step by step
                </Link>
                <BookmarkActions questionId={b.question_id} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
