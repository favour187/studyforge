import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { onboardingSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { withCatalogFallback, snap } from "@/lib/catalog-fallback";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest) => {
  if (!(await rateLimit(clientKey(req, "onboarding"), 20, 60_000))) return rateLimitResponse();

  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "You need to be signed in.", "unauthenticated");

  const body = await readJson(req, onboardingSchema);

  // Exams must exist — a student can prepare for several at once.
  // Validation reads fall back to the bundled catalog on a quota day so
  // onboarding never blocks new users.
  let examIds: string[] = [];
  let examTrack = body.examTrack;
  if (body.examIds && body.examIds.length > 0) {
    const rows = await withCatalogFallback(
      () =>
        query<{ id: string; board: string }>(
          `SELECT id, board FROM examinations WHERE id IN (SELECT value FROM json_each(?1))`,
          [JSON.stringify(body.examIds)],
        ),
      () =>
        (snap.exams() as unknown as { id: string; board: string }[]).filter((e) =>
          body.examIds!.includes(e.id),
        ),
    );
    if (rows.length !== body.examIds.length) {
      throw new HttpError(400, "One or more selected exams are invalid.", "bad_exams");
    }
    // Preserve the order the student picked them in; the first one is primary
    const byId = new Map(rows.map((r) => [r.id, r]));
    examIds = body.examIds.filter((id) => byId.has(id));
    examTrack = (byId.get(examIds[0])?.board ?? body.examTrack) as typeof body.examTrack;
  }

  // Subjects must exist (and belong to the chosen exam when provided)
  if (body.subjects.length > 0) {
    const rows = await withCatalogFallback(
      () =>
        query<{ id: string }>(
          `SELECT id FROM subjects WHERE id IN (SELECT value FROM json_each(?1))`,
          [JSON.stringify(body.subjects)],
        ),
      () => (snap.subjects() as unknown as { id: string }[]).filter((s) => body.subjects.includes(s.id)),
    );
    if (rows.length !== body.subjects.length) {
      throw new HttpError(400, "One or more selected subjects are invalid.", "bad_subjects");
    }
  }

  await query(
    `UPDATE profiles
        SET display_name   = COALESCE(NULLIF(?2, ''), display_name),
            exam_track     = ?3,
            exam_ids       = ?4,
            academic_level = COALESCE(NULLIF(?5, ''), academic_level),
            subjects       = ?6,
            goals          = ?7,
            timezone       = COALESCE(NULLIF(?8, ''), timezone),
            onboarded      = 1,
            updated_at     = datetime('now')
      WHERE user_id = ?1`,
    [
      user.id,
      body.displayName ?? "",
      examTrack,
      JSON.stringify(examIds),
      body.academicLevel ?? "",
      JSON.stringify(body.subjects),
      JSON.stringify(body.goals),
      body.timezone,
    ],
  );

  // First study plan so the planner is never empty on day one
  const existing = await queryOne(
    `SELECT id FROM study_plans WHERE user_id = ?1 AND archived_at IS NULL LIMIT 1`,
    [user.id],
  );
  if (!existing) {
    const start = new Date();
    const end = new Date();
    end.setDate(end.getDate() + 30);
    const plan = await queryOne<{ id: string }>(
      `INSERT INTO study_plans (user_id, title, start_date, end_date)
       VALUES (?1, ?2, ?3, ?4) RETURNING id`,
      [user.id, "My 30-day preparation plan", start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)],
    );
    if (plan) {
      await query(
        `INSERT INTO plan_tasks (plan_id, user_id, title, scheduled_date, duration_minutes)
         VALUES (?1, ?2, 'Take a diagnostic practice test', ?3, 40)`,
        [plan.id, user.id, start.toISOString().slice(0, 10)],
      );
      await query(
        `INSERT INTO plan_tasks (plan_id, user_id, title, scheduled_date, duration_minutes)
         VALUES (?1, ?2, 'Review every topic you got wrong today', ?3, 30)`,
        [plan.id, user.id, new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)],
      );
    }
  }

  // Welcome notification
  await query(
    `INSERT INTO notifications (user_id, type, title, body, href)
     VALUES (?1, 'welcome', 'Welcome to StudyForge', 'Run your first timed CBT to get a baseline score and personalised recommendations.', '/exams')`,
    [user.id],
  );

  return ok({ ok: true, onboarded: true });
});
