import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { SampleQuestions } from "./sample-questions";
import { getPublicExam, listPublicSubjects, samplePublicQuestions } from "@/lib/public-bank";
import { PageMain, PublicOnly, SignedInOnly } from "@/components/marketing-frame";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** One honest, unique paragraph per exam — the rest of the copy is data. */
const INTROS: Record<string, string> = {
  jamb:
    "The UTME is four subjects in one sitting against the clock. Practise the real thing: same timing, same navigation, same instant marking you will face on exam day.",
  waec:
    "The WASSCE rewards careful working — our explanations show the full method, the way markers award it, not just the final option.",
  neco:
    "NECO papers follow the senior-secondary syllabus closely; drilling real questions by subject is the fastest way to find your gaps before the exam finds them.",
  nabteb:
    "NABTEB combines trade and general subjects — practise both sides by topic, with every answer explained.",
  ijmb:
    "IJMB advanced-level preparation for direct entry — build subject mastery before the universities see your score.",
  jupeb:
    "JUPEB direct-entry preparation with subject-by-subject drills and progress tracking.",
  "post-utme":
    "Every school sets its own Post-UTME style — rehearse the format that matters: timed questions, quick navigation, no excuses on the day.",
};

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const exam = await getPublicExam(slug);
  if (!exam) return { title: "Past questions" };
  const years = exam.first_year ? ` (${exam.first_year}–${exam.last_year})` : "";
  return {
    title: `Free ${exam.name} past questions & answers${years} · ${exam.subject_count} subjects`,
    description: `Read real ${exam.name} past questions with worked answers${years} — ${exam.question_count.toLocaleString()} questions across ${exam.subject_count} subjects. Free to browse; practise full timed papers inside the StudyForge CBT simulator.`,
  };
}

export default async function ExamPastQuestionsPage({ params }: Params) {
  const { slug } = await params;
  const exam = await getPublicExam(slug);
  if (!exam) notFound();
  const subjects = await listPublicSubjects(exam.id, 60);
  const samples = await samplePublicQuestions({ examId: exam.id }, 3);
  const years = exam.first_year ? `${exam.first_year}–${exam.last_year}` : "";

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicOnly>
        <SiteHeader />
      </PublicOnly>
      <PageMain className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <Link href="/past-questions" className="text-sm font-medium text-ink-muted hover:text-ink">
          ← All examinations
        </Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight">
          {exam.name} past questions &amp; answers
        </h1>
        <p className="mt-2 text-ink-muted">
          {exam.question_count.toLocaleString()} questions · {exam.subject_count} subjects
          {years ? ` · ${years}` : ""}
        </p>
        <p className="mt-4 max-w-2xl leading-relaxed text-ink">
          {INTROS[exam.slug] ??
            `Practise real ${exam.name} past questions by subject — every question you meet inside is real, and the full papers run inside a timed simulator that marks you instantly.`}
        </p>

        <h2 className="mt-10 text-xl font-semibold">Browse by subject</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {subjects.map((s) => (
            <Link
              key={s.id}
              href={`/past-questions/${exam.slug}/${s.slug}`}
              className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm transition-colors hover:border-primary/40 hover:text-primary"
            >
              {s.name} <span className="text-ink-faint">{s.question_count}</span>
            </Link>
          ))}
        </div>

        {samples.length > 0 && (
          <>
            <h2 className="mt-12 text-xl font-semibold">Sample questions with answers</h2>
            <p className="mt-1 text-sm text-ink-muted">
              A taste of the bank — the full set, timed and marked, is inside.
            </p>
            <SampleQuestions questions={samples} />
          </>
        )}

        <section className="mt-12 rounded-card border border-primary/25 bg-primary-soft p-6">
          <h2 className="text-lg font-semibold">Practise the full paper — free</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Create a free account to sit {exam.name} papers in the CBT simulator: real timing, question
            navigation, review flags, instant marking and a subject-by-subject breakdown of where you stand.
          </p>
          <PublicOnly>
            <Link href="/register" className="btn btn-primary mt-4 inline-flex items-center gap-1.5">
              Start practising free <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </PublicOnly>
          <SignedInOnly>
            <Link href={`/exams/${slug}`} className="btn btn-primary mt-4 inline-flex items-center gap-1.5">
              Practise {exam.name} <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </SignedInOnly>
        </section>
      </PageMain>
      <PublicOnly>
        <SiteFooter />
      </PublicOnly>
    </div>
  );
}
