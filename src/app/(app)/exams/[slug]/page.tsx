import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getExamBySlug, listSubjects } from "@/lib/exams";
import { ExamDetailView } from "@/components/exam-detail";

export const metadata: Metadata = { title: "Examination" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ExamDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = (await getCurrentUser())!;
  const row = await getExamBySlug(slug);
  if (!row) notFound();
  const exam = { ...row, question_count: row.question_count ?? 0 };
  const subjects = (await listSubjects(row.id, user.id)).map((s) => ({
    ...s,
    question_count: s.question_count ?? 0,
    topic_count: s.topic_count ?? 0,
  }));

  return <ExamDetailView exam={exam} subjects={subjects} />;
}
