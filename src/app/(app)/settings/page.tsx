import type { Metadata } from "next";
import { SettingsClient } from "@/components/profile-settings";

export const metadata: Metadata = { title: "Settings" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function SettingsPage() {
  return <SettingsClient />;
}
