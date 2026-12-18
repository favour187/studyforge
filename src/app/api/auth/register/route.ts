import { NextRequest, NextResponse } from "next/server";
import { handler, fail, created, clientKey, rateLimit, rateLimitResponse, readJson } from "@/lib/api";
import { registerSchema } from "@/lib/validation";
import { hashPassword, createSession, setSessionCookie, clientIp } from "@/lib/auth";
import { queryOne } from "@/lib/db";

export const runtime = "nodejs";

export const POST = handler(async (req: NextRequest) => {
  // Registration is sensitive: 5 attempts / 10 min per IP
  if (!(await rateLimit(clientKey(req, "register"), 5, 10 * 60_000))) {
    return rateLimitResponse(10 * 60_000);
  }

  const { email, password, displayName } = await readJson(req, registerSchema);

  const existing = await queryOne<{ id: string }>(`SELECT id FROM users WHERE lower(email) = ?1`, [email]);
  if (existing) {
    // Do not confirm account existence beyond what's unavoidable; keep message generic-ish
    // but a duplicate sign-up is a common, recoverable UX case.
    return fail(409, "An account with this email already exists. Try logging in instead.", {
      code: "email_taken",
    });
  }

  const passwordHash = await hashPassword(password);
  const user = await queryOne<{ id: string }>(
    `INSERT INTO users (email, password_hash) VALUES (?1, ?2)
      RETURNING id`,
    [email, passwordHash],
  );
  if (!user) return fail(500, "Could not create your account. Please try again.");

  await queryOne(
    `INSERT INTO profiles (user_id, display_name) VALUES (?1, ?2) RETURNING user_id`,
    [user.id, displayName],
  );

  const token = await createSession(user.id, {
    userAgent: req.headers.get("user-agent"),
    ip: await clientIp(),
  });
  await setSessionCookie(token);

  return created({
    user: {
      id: user.id,
      email,
      displayName,
      onboarded: false,
      examTrack: null,
    },
  });
});
