import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { TutorClient } from "@/components/tutor";

export const metadata: Metadata = { title: "AI Tutor" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function TutorPage({
  searchParams,
}: {
  searchParams: Promise<{ questionId?: string }>;
}) {
  const user = (await getCurrentUser())!;
  const { questionId } = await searchParams;
  return <TutorClient initialQuestionId={questionId ?? null} level={null} />;
}
