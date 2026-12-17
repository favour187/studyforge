import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { RoomsClient } from "@/components/rooms-client";

export const metadata: Metadata = { title: "Study rooms" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function RoomsPage() {
  const user = (await getCurrentUser())!;
  return <RoomsClient displayName={user.displayName} />;
}
