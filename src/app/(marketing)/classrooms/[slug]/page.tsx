import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { ClassroomPlayer } from "@/components/classroom-player";
import { getClassroom, getSegments, getQuestions, countView } from "@/lib/classrooms";
import { getCurrentUser } from "@/lib/auth";
import { PageMain, PublicOnly } from "@/components/marketing-frame";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const classroom = await getClassroom(slug).catch(() => null);
  if (!classroom) return { title: "Classroom not found — StudyForge" };
  return {
    title: `${classroom.title} — free AI class with a Nigerian teacher | StudyForge`,
    description: `${classroom.description} An AI teacher speaking Nigerian English teaches this ${classroom.subject} class — voice, chalkboard and questions. Free.`,
  };
}

export default async function ClassroomPage({ params }: Props) {
  const { slug } = await params;
  const classroom = await getClassroom(slug).catch(() => null);
  if (!classroom) notFound();

  const [segments, questions, user] = await Promise.all([
    getSegments(classroom.id),
    getQuestions(classroom.id),
    getCurrentUser().catch(() => null),
  ]);
  await countView(slug);

  return (
    <div className="min-h-dvh bg-canvas">
      <PublicOnly>
        <SiteHeader />
      </PublicOnly>
      <PageMain className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <Link href="/classrooms" className="text-sm font-medium text-ink-muted transition-colors hover:text-ink">
          ← AI classrooms
        </Link>
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">
          {classroom.level || "Free AI classroom"} · {classroom.subject}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{classroom.title}</h1>
        <p className="mt-2 text-ink-muted">{classroom.description}</p>
        <div className="mt-8">
          <ClassroomPlayer
            classroom={classroom}
            segments={segments}
            questions={questions}
            signedIn={Boolean(user)}
          />
        </div>
        <p className="mt-8 rounded-card border border-line bg-surface p-4 text-sm text-ink-muted">
          After this class: practise it.{" "}
          <Link href="/exams" className="font-medium text-primary hover:underline">
            Drill past questions
          </Link>{" "}
          or{" "}
          <Link href="/library" className="font-medium text-primary hover:underline">
            read the study guides in the library
          </Link>
          . Your teacher is AI — always double-check important exam facts against your syllabus.
        </p>
      </PageMain>
      <PublicOnly>
        <SiteFooter />
      </PublicOnly>
    </div>
  );
}
