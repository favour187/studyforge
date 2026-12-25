import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { NoCopy } from "@/components/no-copy";
import { getLibraryText } from "@/lib/library";
import { PageMain, PublicOnly } from "@/components/marketing-frame";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const t = await getLibraryText(slug).catch(() => null);
  if (!t) return { title: "Text not found — StudyForge" };
  return {
    title: `${t.title} (${t.author}) — free ${t.exam_slug.toUpperCase()} study guide | StudyForge`,
    description: `Study guide for ${t.title} by ${t.author}, prescribed for ${t.exam_slug.toUpperCase()} ${t.year_from}–${t.year_to}: summary, characters, themes and the facts examiners test — free.`,
  };
}

/** Render the guide's light markdown: "## " headings, blank-line paragraphs. */
function GuideBody({ md }: { md: string }) {
  const blocks = md.split(/\n\n+/);
  return (
    <div className="space-y-4">
      {blocks.map((b, i) => {
        const trimmed = b.trim();
        if (trimmed.startsWith("## ")) {
          return (
            <h2 key={i} className="mt-8 text-lg font-bold text-ink">
              {trimmed.slice(3)}
            </h2>
          );
        }
        if (trimmed.startsWith("- ")) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5 text-ink-muted">
              {trimmed.split("\n").map((li, j) => (
                <li key={j}>{li.replace(/^- /, "")}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="leading-relaxed text-ink-muted">
            {trimmed}
          </p>
        );
      })}
    </div>
  );
}

export default async function LibraryTextPage({ params }: Props) {
  const { slug } = await params;
  const t = await getLibraryText(slug).catch(() => null);
  if (!t) notFound();

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicOnly>
        <SiteHeader />
      </PublicOnly>
      <PageMain className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <Link href="/library" className="text-sm font-medium text-ink-muted transition-colors hover:text-ink">
          ← Books library
        </Link>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-accent">
          {t.category} · {t.exam_slug.toUpperCase()} {t.year_from === t.year_to ? t.year_from : `${t.year_from}–${t.year_to}`}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{t.title}</h1>
        <p className="mt-1 text-lg text-ink-muted">{t.author}</p>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          {t.public_domain ? (
            <span className="font-medium text-success">Public domain — free to read in full</span>
          ) : (
            <span className="font-medium text-ink-muted">
              © {t.author} — all rights reserved. StudyForge carries the study guide only; read the book itself
              via the legal source below.
            </span>
          )}
          <span className="text-ink-faint">Copying is disabled on this page.</span>
        </div>

        <NoCopy className="mt-4 rounded-card border border-line bg-surface p-5">
          <GuideBody md={t.summary_md} />
        </NoCopy>

        {t.full_text ? (
          <NoCopy className="mt-8">
            <section>
              <h2 className="text-lg font-bold">Read the full text (public domain)</h2>
              <pre className="mt-4 overflow-x-auto whitespace-pre-wrap rounded-card border border-line bg-[#20362a] p-6 font-serif text-[#e8f0e5]">
                {t.full_text}
              </pre>
            </section>
          </NoCopy>
        ) : null}

        {t.source_url ? (
          <p className="mt-6 text-sm text-ink-muted">
            Read the original legally:{" "}
            <a href={t.source_url} rel="noopener noreferrer nofollow" target="_blank" className="font-medium text-primary hover:underline">
              {new URL(t.source_url).host}
            </a>
          </p>
        ) : null}

        {slug === "wounds-to-wings" ? (
          <div className="mt-8 rounded-card border border-primary/30 bg-primary-soft p-4 text-sm">
            <p className="font-semibold text-ink">Interactive AI lesson for the JAMB 2027 reading text</p>
            <p className="mt-1 text-ink-muted">
              Mrs. Bala teaches this novel step by step — speaking, writing the key facts on the board and
              answering your questions. About 10 of your 60 English questions come from this book.
            </p>
            <Link
              href="/classrooms/wounds-to-wings-jamb-2027-novel"
              className="btn btn-primary mt-3"
            >
              Start the lesson
            </Link>
          </div>
        ) : null}

        <div className="mt-8 rounded-card border border-line bg-canvas p-4 text-sm text-ink-muted">
          Test yourself on this text:{" "}
          <Link href="/classrooms" className="font-medium text-primary hover:underline">
            take the AI classroom
          </Link>{" "}
          or{" "}
          <Link href="/exams" className="font-medium text-primary hover:underline">
            drill predicted and past questions
          </Link>
          .
        </div>

        <p className="mt-6 text-xs text-ink-faint">
          StudyForge hosts full texts only for works in the public domain. For copyrighted books, buy the original —
          it supports the authors who write Nigerian stories.
        </p>
      </PageMain>
      <PublicOnly>
        <SiteFooter />
      </PublicOnly>
    </div>
  );
}
