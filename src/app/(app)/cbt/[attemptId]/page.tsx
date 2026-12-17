import type { Metadata } from "next";
import { CbtSession } from "@/components/cbt";

export const metadata: Metadata = { title: "Exam in progress" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function CbtPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params;
  return <CbtSession attemptId={attemptId} />;
}
