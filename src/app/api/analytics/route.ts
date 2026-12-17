import { NextRequest } from "next/server";
import { handler, ok, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import {
  getOverview,
  getSubjectStats,
  getTopicStats,
  getAttemptHistory,
  getRecommendations,
} from "@/lib/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const days = Math.min(180, Math.max(7, Number(req.nextUrl.searchParams.get("days") ?? 30)));
  const view = req.nextUrl.searchParams.get("view") ?? "full";

  if (view === "overview") {
    return ok({ overview: await getOverview(user.id, days) });
  }

  const [overview, subjects, topics, history, recommendations] = await Promise.all([
    getOverview(user.id, days),
    getSubjectStats(user.id),
    getTopicStats(user.id),
    getAttemptHistory(user.id, 30),
    getRecommendations(user.id, 5),
  ]);

  return ok({ overview, subjects, topics, history, recommendations });
});
