import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError } from "@/lib/api";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

const updateSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
  bio: z.string().max(400).nullable().optional(),
  avatarUrl: z.string().url().max(500).nullable().optional(),
  examTrack: z.string().max(40).nullable().optional(),
  /** One or many examinations the student is preparing for. */
  examIds: z.array(z.string().uuid()).min(1).max(8).optional(),
  academicLevel: z.string().max(40).nullable().optional(),
  goals: z.array(z.string().max(120)).max(10).optional(),
  /** Daily study digest email (in-app notification always on). */
  emailNotify: z.boolean().optional(),
});

export const GET = handler(async () => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const profile = await queryOne<{
    display_name: string;
    avatar_url: string | null;
    bio: string | null;
    exam_track: string | null;
    exam_ids: string[];
    academic_level: string | null;
    goals: string[];
    streak_days: number;
    locale: string;
    timezone: string;
    email_notify: number;
    created_at: Date;
  }>(
    `SELECT display_name, avatar_url, bio, exam_track, exam_ids, academic_level,
            goals, streak_days, locale, timezone, email_notify, created_at
       FROM profiles WHERE user_id = ?1`,
    [user.id],
  );

  // Resolve the selected examinations so the UI can render real badges
  const examIds: string[] = Array.isArray(profile?.exam_ids) ? profile!.exam_ids : [];
  const exams =
    examIds.length > 0
      ? await query<{ id: string; slug: string; name: string; board: string; colour: string }>(
          `SELECT id, slug, name, board, colour FROM examinations
            WHERE id IN (SELECT value FROM json_each(?1))`,
          [JSON.stringify(examIds)],
        )
      : [];
  const examOrder = new Map(examIds.map((id, i) => [id, i]));
  exams.sort((a, b) => (examOrder.get(a.id) ?? 0) - (examOrder.get(b.id) ?? 0));

  const stats = await queryOne<{
    attempts: number;
    answered: number;
    correct: number;
    avg_percent: number;
    focus_minutes: number;
    experience: number;
    bookmarks: number;
    rooms: number;
  }>(
    `SELECT
       (SELECT count(*) FROM exam_attempts WHERE user_id = ?1) AS attempts,
       (SELECT COALESCE(sum(a.correct_count + a.incorrect_count + a.skipped_count),0)
          FROM exam_attempts a WHERE a.user_id = ?1) AS answered,
       (SELECT COALESCE(sum(a.correct_count),0) FROM exam_attempts a WHERE a.user_id = ?1) AS correct,
       (SELECT COALESCE(avg(a.score_percent),0) FROM exam_attempts a
          WHERE a.user_id = ?1 AND a.status = 'submitted' AND a.score_percent IS NOT NULL) AS avg_percent,
       (SELECT COALESCE(focus_minutes,0) FROM profiles WHERE user_id = ?1) AS focus_minutes,
       (SELECT COALESCE(experience,0) FROM profiles WHERE user_id = ?1) AS experience,
       (SELECT count(*) FROM bookmarks WHERE user_id = ?1) AS bookmarks,
       (SELECT count(*) FROM room_participants WHERE user_id = ?1 AND status = 'active') AS rooms`,
    [user.id],
  );

  return ok({
    email: user.email,
    role: user.role,
    profile: profile
      ? {
          displayName: profile.display_name,
          avatarUrl: profile.avatar_url,
          bio: profile.bio,
          examTrack: profile.exam_track,
          examIds: exams.map((e) => e.id),
          exams: exams.map((e) => ({ id: e.id, slug: e.slug, name: e.name, board: e.board, colour: e.colour })),
          academicLevel: profile.academic_level,
          goals: profile.goals ?? [],
          streakDays: profile.streak_days,
          locale: profile.locale,
          timezone: profile.timezone,
          emailNotify: profile.email_notify === 1,
          memberSince: profile.created_at,
        }
      : null,
    stats: {
      attempts: stats?.attempts ?? 0,
      answered: stats?.answered ?? 0,
      correct: stats?.correct ?? 0,
      accuracy: stats && stats.answered > 0 ? Number(stats.correct) / Number(stats.answered) : 0,
      avgPercent: Number(stats?.avg_percent ?? 0),
      focusMinutes: stats?.focus_minutes ?? 0,
      experience: stats?.experience ?? 0,
      bookmarks: stats?.bookmarks ?? 0,
      rooms: stats?.rooms ?? 0,
    },
  });
});

export const PUT = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const body = await readJson(req, updateSchema);

  // When the exam list changes, keep the primary track in sync with it
  let examTrack = body.examTrack ?? null;
  if (body.examIds && body.examIds.length > 0) {
    const rows = await query<{ id: string; board: string }>(
      `SELECT id, board FROM examinations WHERE id IN (SELECT value FROM json_each(?1))`,
      [JSON.stringify(body.examIds)],
    );
    if (rows.length !== body.examIds.length) {
      throw new HttpError(400, "One or more selected exams are invalid.", "bad_exams");
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ordered = body.examIds.filter((id) => byId.has(id));
    examTrack = byId.get(ordered[0])?.board ?? examTrack;
  }

  const updated = await queryOne(
    `UPDATE profiles SET
        display_name   = COALESCE(?2, display_name),
        bio            = CASE WHEN ?3 THEN ?4 ELSE bio END,
        avatar_url     = CASE WHEN ?5 THEN ?6 ELSE avatar_url END,
        exam_track     = COALESCE(?7, exam_track),
        exam_ids       = COALESCE(?10, exam_ids),
        academic_level = COALESCE(?8, academic_level),
        goals          = COALESCE(?9, goals),
        email_notify   = COALESCE(?11, email_notify),
        updated_at     = datetime('now')
      WHERE user_id = ?1
      RETURNING display_name`,
    [
      user.id,
      body.displayName ?? null,
      body.bio !== undefined,
      body.bio ?? null,
      body.avatarUrl !== undefined,
      body.avatarUrl ?? null,
      examTrack,
      body.academicLevel ?? null,
      body.goals ? JSON.stringify(body.goals) : null,
      body.examIds ? JSON.stringify(body.examIds) : null,
      body.emailNotify === undefined ? null : body.emailNotify ? 1 : 0,
    ],
  );
  if (!updated) throw new HttpError(404, "Profile not found.", "not_found");
  return ok({ ok: true, displayName: updated.display_name });
});
