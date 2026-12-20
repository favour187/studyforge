import { NextRequest } from "next/server";
import { handler, ok, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { runSyncback } from "@/lib/syncback";

/**
 * Manual failover-buffer drain. Normally the hourly cron and the lazy
 * recovery trigger handle this, but when D1 has been healthy for hours while
 * the buffer sits undrained (the isolates that saw the failure were
 * recycled), this endpoint lets an operator pour the mirror back into D1 on
 * demand instead of waiting.
 *
 * Auth: a bearer token matching the SF_INTERNAL_TOKEN worker secret — no
 * user account has this power, so it can never be phished from a student.
 */
export const runtime = "nodejs";
export const maxDuration = 300;

export const POST = handler(async (req: NextRequest) => {
  const expected = process.env.SF_INTERNAL_TOKEN?.trim();
  const presented = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!expected || !presented || presented !== expected) {
    throw new HttpError(401, "Unauthorized.", "unauthorized");
  }
  if (!(await rateLimit(clientKey(req, "admin-syncback"), 12, 300_000))) {
    return rateLimitResponse(300_000);
  }

  const report = await runSyncback("manual");
  return ok({
    trigger: report.trigger,
    skipped: report.skipped ?? null,
    synced: report.synced,
    errors: report.errors,
    startedAt: report.startedAt,
    finishedAt: report.finishedAt ?? null,
  });
});
