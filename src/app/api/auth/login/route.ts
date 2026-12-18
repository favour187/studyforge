import { NextRequest } from "next/server";
import { handler, fail, ok, clientKey, rateLimit, rateLimitResponse, readJson } from "@/lib/api";
import { loginSchema } from "@/lib/validation";
import { verifyPassword, createSession, setSessionCookie, clientIp } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest) => {
  // Brute-force protection: 10 attempts / 5 min per IP
  const key = clientKey(req, "login");
  if (!(await rateLimit(key, 10, 5 * 60_000))) {
    return rateLimitResponse(5 * 60_000);
  }

  const { email, password } = await readJson(req, loginSchema);

  const user = await queryOne<{ id: string; password_hash: string; status: string }>(
    `SELECT id, password_hash, status FROM users WHERE lower(email) = ?1`,
    [email],
  );

  // Constant-ish work even when the user doesn't exist, to blunt timing attacks
  const valid = user
    ? await verifyPassword(password, user.password_hash)
    : await verifyPassword(password, "scrypt?16384?8?1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA");

  if (!user || !valid) {
    return fail(401, "Incorrect email or password.", { code: "invalid_credentials" });
  }
  if (user.status !== "active") {
    return fail(403, "This account has been suspended. Contact support.", { code: "suspended" });
  }

  const token = await createSession(user.id, {
    userAgent: req.headers.get("user-agent"),
    ip: await clientIp(),
  });
  await setSessionCookie(token);

  const profile = await queryOne<{ display_name: string; onboarded: boolean; exam_track: string | null }>(
    `SELECT display_name, onboarded, exam_track FROM profiles WHERE user_id = ?1`,
    [user.id],
  );

  await query(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?1`, [user.id]);

  return ok({
    user: {
      id: user.id,
      email,
      displayName: profile?.display_name ?? email.split("@")[0],
      onboarded: profile?.onboarded ?? false,
      examTrack: profile?.exam_track ?? null,
    },
  });
});
