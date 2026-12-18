import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { attemptAnswerSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { saveAnswer } from "@/lib/attempts";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, `answer:${user.id}`), 240, 60_000))) return rateLimitResponse();

  const { id } = await ctx.params;
  const input = await readJson(req, attemptAnswerSchema);
  const result = await saveAnswer(user.id, id, input);
  return ok(result);
});
