import type { Metadata } from "next";
import { PlannerClient } from "@/components/planner";

export const metadata: Metadata = { title: "Study Planner" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function PlannerPage() {
  return <PlannerClient />;
}
