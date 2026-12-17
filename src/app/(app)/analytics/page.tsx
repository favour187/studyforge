import type { Metadata } from "next";
import { AnalyticsClient } from "@/components/analytics";

export const metadata: Metadata = { title: "Analytics" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function AnalyticsPage() {
  return <AnalyticsClient />;
}
