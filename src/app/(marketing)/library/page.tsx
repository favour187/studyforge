import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen } from "lucide-react";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { listLibrary } from "@/lib/library";
import { PageMain, PublicOnly } from "@/components/marketing-frame";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Books library — every prescribed text for JAMB, WAEC & NECO, free study guides",
  description:
    "The prescribed novels, drama and poetry for JAMB, WAEC and NECO — Wounds to Wings, The Life Changer, Antony and Cleopatra, The Lion and the Jewel and more — with free study guides, key facts and where to read each book legally.",
};

const EXAM_LABEL: Record<string, string> = {
  jamb: "JAMB UTME — reading text",
  waec: "WAEC — harmonised 2026–2030 list",
  neco: "NECO — current list",
};

export default async function LibraryHub() {
  let texts: Awaited<ReturnType<typeof listLibrary>> = [];
  try {
    texts = await listLibrary();
  } catch {
    /* DB unavailable — empty hub */
  }
  const byExam = new Map<string, typeof texts>();
  for (const t of texts) {
    if (!byExam.has(t.exam_slug)) byExam.set(t.exam_slug, []);
    byExam.get(t.exam_slug)!.push(t);
  }

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicOnly>
        <SiteHeader />
      </PublicOnly>
      <PageMain className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight">The books library</h1>
        <p className="mt-3 max-w-2xl text-ink-muted">
          Every text prescribed for the Nigerian exams, in one place — with a free study guide for each: what it is
          about, the characters and facts examiners actually test, and where to read the book legally. Public-domain
          classics (Shakespeare, older poems) can be read right here.
        </p>
        {[...byExam.entries()].map(([exam, list]) => (
          <section key={exam} className="mt-10">
            <h2 className="text-lg font-bold">{EXAM_LABEL[exam] ?? exam.toUpperCase()}</h2>
            <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((t) => (
                <Link
                  key={t.id}
                  href={`/library/${t.slug}`}
                  className="group flex flex-col rounded-card border border-line bg-surface p-5 transition-colors hover:border-primary/40"
                >
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-accent">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden />
                    {t.category}
                  </p>
                  <p className="mt-1 text-base font-semibold leading-snug">{t.title}</p>
                  <p className="mt-0.5 text-sm text-ink-muted">{t.author}</p>
                  {(t.has_full ?? t.full_text) ? (
                    <span className="mt-2 inline-flex w-fit items-center gap-1 rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-[0.6875rem] font-semibold text-success">
                      <BookOpen className="h-3 w-3" aria-hidden /> Full text — read free
                    </span>
                  ) : null}
                  <p className="mt-2 text-xs text-ink-faint">
                    {t.year_from === t.year_to ? `${t.year_from}` : `${t.year_from}–${t.year_to}`}
                    {t.public_domain === 1 ? " · read it here (public domain)" : " · study guide"}
                  </p>
                  <p className="mt-auto pt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
                    Open the guide
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </p>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </PageMain>
      <PublicOnly>
        <SiteFooter />
      </PublicOnly>
    </div>
  );
}
