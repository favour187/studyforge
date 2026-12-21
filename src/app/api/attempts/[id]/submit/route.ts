import { NextRequest } from "next/server";
import { handler, ok, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { submitAttempt } from "@/lib/attempts";
import { query } from "@/lib/db";
import { notifyPush } from "@/lib/push";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, `submit:${user.id}`), 20, 60_000))) return rateLimitResponse();

  const { id } = await ctx.params;
  const result = await submitAttempt(user.id, id);

  // Notify: result ready (also surfaces in the bell dropdown)
  await query(
    `INSERT INTO notifications (user_id, type, title, body, href, data)
     VALUES (?1, 'result', 'Your result is ready',
             ?2, ?3, ?4)`,
    [
      user.id,
      `You scored ${result.correct}/${result.total} (${Math.round(result.percent)}%) in this attempt.`,
      `/results/${id}`,
      JSON.stringify({ attemptId: id, percent: result.percent }),
    ],
  );

  // Mirror the bell row to the phone (tap → opens the result). Best-effort.
  await notifyPush(user.id, {
    title: "Your result is ready",
    body: `You scored ${result.correct}/${result.total} (${Math.round(result.percent)}%) in this attempt.`,
    url: `/results/${id}`,
  });

  return ok({ result });
});
