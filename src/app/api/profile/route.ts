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
  academicLevel: z.string().max(40).nullable().optional(),
  goals: z.array(z.string().max(120)).max(10).optional(),
});

export const GET = handler(async () => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const profile = await queryOne<{
    display_name: string;
    avatar_url: string | null;
    bio: string | null;
    exam_track: string | null;
    academic_level: string | null;
    goals: string[];
    streak_days: number;
    locale: string;
    timezone: string;
    created_at: Date;
  }>(
    `SELECT display_name, avatar_url, bio, exam_track, academic_level, goals,
            streak_days, locale, timezone, created_at
       FROM profiles WHERE user_id = $1`,
    [user.id],
  );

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
       (SELECT count(*)::int FROM exam_attempts WHERE user_id = $1) AS attempts,
       (SELECT COALESCE(sum(a.correct_count + a.incorrect_count + a.skipped_count),0)::int
          FROM exam_attempts a WHERE a.user_id = $1) AS answered,
       (SELECT COALESCE(sum(a.correct_count),0)::int FROM exam_attempts a WHERE a.user_id = $1) AS correct,
       (SELECT COALESCE(avg(a.score_percent),0)::numeric FROM exam_attempts a
          WHERE a.user_id = $1 AND a.status = 'submitted' AND a.score_percent IS NOT NULL) AS avg_percent,
       (SELECT COALESCE(focus_minutes,0)::int FROM profiles WHERE user_id = $1) AS focus_minutes,
       (SELECT COALESCE(experience,0)::int FROM profiles WHERE user_id = $1) AS experience,
       (SELECT count(*)::int FROM bookmarks WHERE user_id = $1) AS bookmarks,
       (SELECT count(*)::int FROM room_participants WHERE user_id = $1 AND status = 'active') AS rooms`,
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
          academicLevel: profile.academic_level,
          goals: profile.goals ?? [],
          streakDays: profile.streak_days,
          locale: profile.locale,
          timezone: profile.timezone,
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

  const updated = await queryOne(
    `UPDATE profiles SET
        display_name   = COALESCE($2, display_name),
        bio            = CASE WHEN $3::boolean THEN $4 ELSE bio END,
        avatar_url     = CASE WHEN $5::boolean THEN $6 ELSE avatar_url END,
        exam_track     = COALESCE($7, exam_track),
        academic_level = COALESCE($8, academic_level),
        goals          = COALESCE($9::jsonb, goals),
        updated_at     = now()
      WHERE user_id = $1
      RETURNING display_name`,
    [
      user.id,
      body.displayName ?? null,
      body.bio !== undefined,
      body.bio ?? null,
      body.avatarUrl !== undefined,
      body.avatarUrl ?? null,
      body.examTrack ?? null,
      body.academicLevel ?? null,
      body.goals ? JSON.stringify(body.goals) : null,
    ],
  );
  if (!updated) throw new HttpError(404, "Profile not found.", "not_found");
  return ok({ ok: true, displayName: updated.display_name });
});
