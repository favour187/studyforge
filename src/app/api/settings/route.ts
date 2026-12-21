import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError } from "@/lib/api";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { hashPassword, verifyPassword, createSession, setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";

const updateSchema = z.object({
  locale: z.string().max(20).optional(),
  timezone: z.string().max(64).optional(),
  emailNotify: z.boolean().optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).max(200).optional(),
});

export const GET = handler(async () => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const profile = await queryOne<{ locale: string; timezone: string; display_name: string; email_notify: number }>(
    `SELECT locale, timezone, display_name, email_notify FROM profiles WHERE user_id = ?1`,
    [user.id],
  );
  const push = await queryOne<{ n: number }>(
    `SELECT count(*) AS n FROM push_subscriptions WHERE user_id = ?1`,
    [user.id],
  );

  return ok({
    email: user.email,
    role: user.role,
    locale: profile?.locale ?? "en-NG",
    timezone: profile?.timezone ?? "Africa/Lagos",
    displayName: profile?.display_name ?? "",
    emailNotify: profile?.email_notify === 1,
    pushOn: Number(push?.n ?? 0) > 0,
  });
});

export const PUT = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const body = await readJson(req, updateSchema);

  // Password change requires the current password
  if (body.newPassword) {
    if (!body.currentPassword) {
      throw new HttpError(400, "Enter your current password to set a new one.", "password_required");
    }
    const row = await queryOne<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = ?1`,
      [user.id],
    );
    if (!row || !(await verifyPassword(body.currentPassword, row.password_hash))) {
      throw new HttpError(400, "Current password is incorrect.", "bad_password");
    }
    await query(`UPDATE users SET password_hash = ?2, updated_at = datetime('now') WHERE id = ?1`, [
      user.id,
      await hashPassword(body.newPassword),
    ]);
    // Replace every session (including this one) and hand the client a fresh cookie
    await query(`DELETE FROM sessions WHERE user_id = ?1`, [user.id]);
    const token = await createSession(user.id, {});
    await setSessionCookie(token);
  }

  if (body.locale || body.timezone) {
    await query(
      `UPDATE profiles SET
         locale    = COALESCE(?2, locale),
         timezone  = COALESCE(?3, timezone),
         updated_at = datetime('now')
       WHERE user_id = ?1`,
      [user.id, body.locale ?? null, body.timezone ?? null],
    );
  }

  if (body.emailNotify !== undefined) {
    await query(`UPDATE profiles SET email_notify = ?2, updated_at = datetime('now') WHERE user_id = ?1`, [
      user.id,
      body.emailNotify ? 1 : 0,
    ]);
  }

  return ok({ ok: true });
});
