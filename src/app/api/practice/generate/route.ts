import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { practiceGenerateSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { generatePracticeSet } from "@/lib/ai-questions";
import { AiUnavailableError } from "@/lib/ai";

/**
 * Generate an AI practice set grounded in real same-year past questions.
 * Rate-limited hard: generation costs real tokens — 8 sets per user per
 * hour is far beyond any honest study session.
 */
export const runtime = "nodejs";
export const maxDuration = 300;

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, `ai-practice:${user.id}`), 8, 3600_000))) {
    return rateLimitResponse(3600_000);
  }
  const body = await readJson(req, practiceGenerateSchema);
  try {
    const result = await generatePracticeSet(user.id, {
      examId: body.examId,
      subjectId: body.subjectId,
      year: body.year ?? null,
      count: body.count,
    });
    return ok(result);
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      throw new HttpError(503, "The AI is not available right now — try again shortly.", "ai_unavailable");
    }
    if (err instanceof Error && err.message === "generation_failed") {
      throw new HttpError(502, "The AI could not write good questions this time — please try again.", "generation_failed");
    }
    if (err instanceof Error && err.message === "storage_unavailable") {
      throw new HttpError(503, "We could not save your practice paper just now. Please try again in a few minutes.", "storage_unavailable");
    }
    if (err instanceof Error && err.message === "bad_exam_or_subject") {
      throw new HttpError(400, "That exam or subject does not exist.", "bad_exam_or_subject");
    }
    throw err;
  }
});
