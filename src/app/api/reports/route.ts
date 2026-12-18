import { NextRequest } from "next/server";
import { handler, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { reportCreateSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query } from "@/lib/db";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "reports"), 5, 60_000))) return rateLimitResponse();

  const body = await readJson(req, reportCreateSchema);
  await query(
    `INSERT INTO content_reports (reporter_id, target_type, target_id, reason, details)
     VALUES (?1,?2,?3,?4,?5)`,
    [user.id, body.targetType, body.targetId, body.reason, body.details ?? null],
  );
  return created({ ok: true, message: "Report submitted. A moderator will review it." });
});
