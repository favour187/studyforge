import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { SampleQuestions } from "../sample-questions";
import { getPublicExam, getPublicSubject, listPublicSubjects, samplePublicQuestions } from "@/lib/public-bank";
import { PageMain, PublicOnly, SignedInOnly } from "@/components/marketing-frame";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ slug: string; subject: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, subject: subjectSlug } = await params;
  const exam = await getPublicExam(slug);
  const subject = exam ? await getPublicSubject(exam.id, subjectSlug) : null;
  if (!exam || !subject) return { title: "Past questions" };
  const years = subject.first_year ? ` (${subject.first_year}–${subject.last_year})` : "";
  return {
    title: `Free ${exam.name} ${subject.name} past questions & answers${years}`,
    description: `Real ${exam.name} ${subject.name} past questions with worked answers${years} — ${subject.question_count.toLocaleString()} questions in the bank. Read samples free, then drill the full topic set inside the timed CBT simulator.`,
  };
}

export default async function SubjectPastQuestionsPage({ params }: Params) {
  const { slug, subject: subjectSlug } = await params;
  const exam = await getPublicExam(slug);
  if (!exam) notFound();
  const subject = await getPublicSubject(exam.id, subjectSlug);
  if (!subject) notFound();
  const [samples, siblings] = await Promise.all([
    samplePublicQuestions({ subjectId: subject.id }, 3),
    listPublicSubjects(exam.id, 60),
  ]);
  const years = subject.first_year ? `${subject.first_year}–${subject.last_year}` : "";

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicOnly>
        <SiteHeader />
      </PublicOnly>
      <PageMain className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <Link href={`/past-questions/${exam.slug}`} className="text-sm font-medium text-ink-muted hover:text-ink">
          ← {exam.name}
        </Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight">
          {exam.name} {subject.name} past questions &amp; answers
        </h1>
        <p className="mt-2 text-ink-muted">
          {subject.question_count.toLocaleString()} questions{years ? ` · ${years}` : ""} · free samples below
        </p>
        <p className="mt-4 max-w-2xl leading-relaxed text-ink">
          Work through real {exam.name} {subject.name} questions — tap any question to reveal the correct
          option and the full explanation. Inside the simulator the same bank runs against the clock with
          instant marking, topic-level analytics and an AI tutor that explains any question you miss.
        </p>

        {samples.length > 0 ? (
          <>
            <h2 className="mt-10 text-xl font-semibold">Sample questions</h2>
            <SampleQuestions questions={samples} />
          </>
        ) : (
          <p className="mt-10 rounded-card border border-line bg-surface p-5 text-sm text-ink-muted">
            The full {subject.name} set ({subject.question_count.toLocaleString()} questions) is available
            inside the simulator — create a free account to practise it.
          </p>
        )}

        <section className="mt-12 rounded-card border border-primary/25 bg-primary-soft p-6">
          <h2 className="text-lg font-semibold">Drill all {subject.question_count.toLocaleString()} {subject.name} questions</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Timed like the real paper, marked instantly, with an AI tutor that walks you through every
            question you get wrong. Free.
          </p>
          <PublicOnly>
            <Link href="/register" className="btn btn-primary mt-4 inline-flex items-center gap-1.5">
              Start practising free <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </PublicOnly>
          <SignedInOnly>
            <Link href={`/exams/${slug}/${subjectSlug}`} className="btn btn-primary mt-4 inline-flex items-center gap-1.5">
              Practise {subject.name} <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </SignedInOnly>
        </section>

        <h2 className="mt-12 text-xl font-semibold">Other {exam.name} subjects</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {siblings
            .filter((s) => s.id !== subject.id)
            .map((s) => (
              <Link
                key={s.id}
                href={`/past-questions/${exam.slug}/${s.slug}`}
                className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm transition-colors hover:border-primary/40 hover:text-primary"
              >
                {s.name} <span className="text-ink-faint">{s.question_count}</span>
              </Link>
            ))}
        </div>
      </PageMain>
      <PublicOnly>
        <SiteFooter />
      </PublicOnly>
    </div>
  );
}
