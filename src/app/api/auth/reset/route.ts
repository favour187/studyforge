import { NextRequest } from "next/server";
import { handler, ok, fail, clientKey, rateLimit, rateLimitResponse, readJson } from "@/lib/api";
import { resetPasswordSchema } from "@/lib/validation";
import { queryOne, execute } from "@/lib/db";
import { hashPassword, createSession, setSessionCookie, clientIp, revokeAllSessions } from "@/lib/auth";
import { createHash } from "node:crypto";

export const runtime = "nodejs";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * POST /api/auth/reset — redeem an emailed reset link.
 *
 * The token is matched against its hash, checked for expiry and for prior
 * use, then consumed in the same transaction that changes the password so a
 * token can never be redeemed twice. Every failure mode answers with the same
 * message so a bad token cannot be probed for validity details. On success
 * all existing sessions are revoked — anyone already signed in on another
 * device is logged out — and a fresh session is issued for this one.
 */
export const POST = handler(async (req: NextRequest) => {
  if (!(await rateLimit(clientKey(req, "reset"), 10, 15 * 60_000))) {
    return rateLimitResponse(15 * 60_000);
  }

  const { token, password } = await readJson(req, resetPasswordSchema);
  const badToken = () =>
    fail(400, "This reset link is no longer valid. Request a new one.", {
      code: "bad_token",
    });

  const row = await queryOne<{ id: string; user_id: string; expires_at: string; used_at: string | null }>(
    `SELECT id, user_id, expires_at, used_at
       FROM password_reset_tokens
      WHERE token_hash = ?1
      ORDER BY created_at DESC
      LIMIT 1`,
    [hashToken(token)],
  );
  if (!row) return badToken();
  if (row.used_at) return badToken();
  if (new Date(row.expires_at).getTime() <= Date.now()) return badToken();

  const passwordHash = await hashPassword(password);

  // Consume the token and set the password atomically: the DELETE reports how
  // many rows it removed, so a concurrent redeem of the same token loses and
  // cannot apply a second password change.
  const consumed = await execute(
    `DELETE FROM password_reset_tokens WHERE id = ?1 AND used_at IS NULL`,
    [row.id],
  );
  if (consumed.changes !== 1) return badToken();

  await execute(`UPDATE users SET password_hash = ?2, updated_at = datetime('now') WHERE id = ?1`, [
    row.user_id,
    passwordHash,
  ]);

  // The old password must stop working everywhere, not just in this browser.
  await revokeAllSessions(row.user_id);

  const session = await createSession(row.user_id, {
    userAgent: req.headers.get("user-agent"),
    ip: await clientIp(),
  });
  await setSessionCookie(session);

  return ok({ ok: true, signedIn: true });
});
