import type { Metadata } from "next";
import { NotificationsClient } from "@/components/notifications";

export const metadata: Metadata = { title: "Notifications" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function NotificationsPage() {
  return <NotificationsClient />;
}
