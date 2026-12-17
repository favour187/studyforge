import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { CommunitiesClient } from "@/components/communities";

export const metadata: Metadata = { title: "Communities" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function CommunitiesPage() {
  const user = (await getCurrentUser())!;
  return <CommunitiesClient />;
}
