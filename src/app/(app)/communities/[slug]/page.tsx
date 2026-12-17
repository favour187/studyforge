import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { CommunityDetail } from "@/components/communities";

export const metadata: Metadata = { title: "Community" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function CommunityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = (await getCurrentUser())!;
  const community = await queryOne<{ id: string }>(`SELECT id FROM communities WHERE slug = ?1`, [slug]);
  if (!community) notFound();
  return <CommunityDetail slug={slug} currentUserId={user.id} />;
}
