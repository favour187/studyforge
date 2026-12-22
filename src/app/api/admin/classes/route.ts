import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { queryOne, execute } from "@/lib/db";
import { runClassScheduler, startClass, rebookScheduledClasses } from "@/lib/class-scheduler";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 120;

const actionSchema = z.object({
  action: z.enum(["pass", "force_start", "force_notify", "rebook"]),
  classId: z.string().uuid().optional(),
});

/**
 * Admin control for the live AI classes (SF_INTERNAL_TOKEN bearer):
 *   {"action":"pass"}                    — a full scheduler pass
 *   {"action":"force_start","classId":…} — start one class now (testing /
 *                                          manual demo)
 *   {"action":"force_notify"}            — run only the notification pass
 */
export const POST = handler(async (req: NextRequest) => {
  const expected = process.env.SF_INTERNAL_TOKEN?.trim();
  const presented = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!expected || presented !== expected) throw new HttpError(401, "Admin token required.", "forbidden");
  if (!(await rateLimit(clientKey(req, "admin-classes"), 6, 300_000))) return rateLimitResponse(300_000);

  const body = await readJson(req, actionSchema);

  if (body.action === "pass") {
    return ok({ report: await runClassScheduler() });
  }

  if (body.action === "rebook") {
    // Rebuild the future schedule across subjects (fixes a one-subject week).
    return ok({ report: await rebookScheduledClasses() });
  }

  if (body.action === "force_notify") {
    // Re-arm notifications for classes that already fired them.
    if (body.classId) {
      await execute(`UPDATE ai_classes SET notified = 0 WHERE id = ?1`, [body.classId]);
    }
    const report = await runClassScheduler();
    return ok({ report });
  }

  // force_start
  const classId = body.classId;
  if (!classId) {
    const next = await queryOne<{ id: string }>(
      `SELECT id FROM ai_classes WHERE status = 'scheduled' ORDER BY starts_at ASC LIMIT 1`,
    );
    if (!next) {
      // nothing scheduled — create a fresh one starting now
      const report = await runClassScheduler();
      const fresh = await queryOne<{ id: string }>(
        `SELECT id FROM ai_classes WHERE status = 'scheduled' ORDER BY starts_at ASC LIMIT 1`,
      );
      if (!fresh) throw new HttpError(500, "Could not schedule a class.", "class_failed");
      await execute(`UPDATE ai_classes SET starts_at = datetime('now') WHERE id = ?1`, [fresh.id]);
      void report;
      return ok({ classId: fresh.id, started: await startClass(fresh.id) });
    }
    await execute(`UPDATE ai_classes SET starts_at = datetime('now') WHERE id = ?1`, [next.id]);
    return ok({ classId: next.id, started: await startClass(next.id) });
  }
  await execute(`UPDATE ai_classes SET starts_at = datetime('now') WHERE id = ?1`, [classId]);
  return ok({ classId, started: await startClass(classId) });
});
