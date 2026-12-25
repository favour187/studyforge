import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, GraduationCap, Volume2 } from "lucide-react";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { listClassrooms } from "@/lib/classrooms";
import { PageMain, PublicOnly } from "@/components/marketing-frame";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Free AI classrooms — a Nigerian teacher that speaks and writes on the board",
  description:
    "Join a public StudyForge classroom: an AI teacher speaking Nigerian English teaches JAMB, WAEC and NECO topics with voice and a chalkboard. Free, no sign-in needed to learn — ask the teacher questions when you sign in.",
};

export default async function ClassroomsHub() {
  let lessons: Awaited<ReturnType<typeof listClassrooms>> = [];
  try {
    lessons = await listClassrooms();
  } catch {
    /* DB unavailable — empty hub rather than a 500 */
  }

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicOnly>
        <SiteHeader />
      </PublicOnly>
      <PageMain className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight">AI classrooms, free for everybody</h1>
        <p className="mt-3 max-w-2xl text-ink-muted">
          A Nigerian AI teacher that <strong>speaks</strong> — in Nigerian English — and{" "}
          <strong>writes on the chalkboard</strong> as the lesson goes. Learn at your own pace below, or join a{" "}
          <strong>live AI class in the study Rooms</strong> — the teacher teaches at a scheduled time, with room
          voice and a live chalkboard, and answers your questions out loud. No sign-in needed for the
          self-paced lessons.
        </p>
        <div className="mt-4 flex flex-wrap gap-3 text-sm text-ink-muted">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1">
            <Volume2 className="h-4 w-4 text-accent" aria-hidden /> Nigerian English voice
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1">
            <GraduationCap className="h-4 w-4 text-accent" aria-hidden /> Easy calculations, textbook style
          </span>
        </div>

        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {lessons.map((c) => (
            <Link
              key={c.id}
              href={`/classrooms/${c.slug}`}
              className="group flex flex-col rounded-card border border-line bg-surface p-5 transition-colors hover:border-primary/40"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-accent">{c.subject}</p>
              <p className="mt-1 text-lg font-semibold leading-snug">{c.title}</p>
              <p className="mt-2 line-clamp-2 text-sm text-ink-muted">{c.description}</p>
              <p className="mt-3 text-xs text-ink-faint">
                {c.teacher_name} · {c.segments} parts · ~{Math.max(1, Math.round(c.duration_seconds / 60))} min ·{" "}
                {c.views.toLocaleString()} learners
              </p>
              <p className="mt-auto pt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
                {c.audio_mode === "recorded" ? "Enter the classroom (recorded Nigerian voice)" : "Enter the classroom"}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </p>
            </Link>
          ))}
          {lessons.length === 0 ? (
            <p className="text-sm text-ink-muted">Classrooms are being prepared — check back shortly.</p>
          ) : null}
        </div>
      </PageMain>
      <PublicOnly>
        <SiteFooter />
      </PublicOnly>
    </div>
  );
}
