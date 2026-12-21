import { NextRequest } from "next/server";
import { handler, ok, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { runStudyDigest } from "@/lib/email-notifications";

/**
 * Manual trigger for the study-digest sweep (SF_INTERNAL_TOKEN bearer) —
 * same job the hourly cron runs during its 15-16h UTC window. `force`
 * ignores the time window and the onboarding filter so the pipeline can
 * be end-to-end tested at any hour.
 */
export const runtime = "nodejs";
export const maxDuration = 300;

export const POST = handler(async (req: NextRequest) => {
  const expected = process.env.SF_INTERNAL_TOKEN?.trim();
  const presented = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!expected || !presented || presented !== expected) {
    throw new HttpError(401, "Unauthorized.", "unauthorized");
  }
  if (!(await rateLimit(clientKey(req, "admin-notify"), 6, 300_000))) {
    return rateLimitResponse(300_000);
  }
  const body = (await req.json().catch(() => ({}))) as { force?: boolean };
  const report = await runStudyDigest({ force: body.force === true });
  return ok(report);
});
