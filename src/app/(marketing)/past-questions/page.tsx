import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { listPublicExams } from "@/lib/public-bank";
import { PageMain, PublicOnly } from "@/components/marketing-frame";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Free Nigerian past questions & answers — JAMB, WAEC, NECO, NABTEB and more",
  description:
    "Browse real past questions with worked answers for JAMB UTME, WAEC, NECO, NABTEB, IJMB, JUPEB and Post-UTME — free, no sign-in needed to read. Practice the full papers in a real CBT simulator on StudyForge.",
};

export default async function PastQuestionsHub() {
  const exams = await listPublicExams();
  return (
    <div className="min-h-dvh bg-canvas">
      <PublicOnly>
        <SiteHeader />
      </PublicOnly>
      <PageMain className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight">Past questions &amp; answers, free</h1>
        <p className="mt-3 max-w-2xl text-ink-muted">
          Real past questions from Nigerian examinations — read a sample with the worked answer for every
          subject, then practise the full paper inside the timed CBT simulator with instant marking and
          a subject-by-subject breakdown.
        </p>
        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {exams.map((e) => (
            <Link
              key={e.id}
              href={`/past-questions/${e.slug}`}
              className="group rounded-card border border-line bg-surface p-5 transition-colors hover:border-primary/40"
            >
              <p className="text-lg font-semibold">{e.name}</p>
              <p className="mt-1 text-sm text-ink-muted">
                {e.question_count.toLocaleString()} questions · {e.subject_count} subjects
                {e.first_year ? ` · ${e.first_year}–${e.last_year}` : ""}
              </p>
              <p className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
                Browse {e.name} questions
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </p>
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
