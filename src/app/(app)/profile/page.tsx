import type { Metadata } from "next";
import { ProfileClient } from "@/components/profile-settings";

export const metadata: Metadata = { title: "Profile" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function ProfilePage() {
  return <ProfileClient />;
}
