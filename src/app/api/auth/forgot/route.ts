import { NextRequest } from "next/server";
import { handler, ok, clientKey, rateLimit, rateLimitResponse, readJson } from "@/lib/api";
import { forgotPasswordSchema } from "@/lib/validation";
import { queryOne, execute } from "@/lib/db";
import { sendMail, passwordResetEmail, isEmailConfigured, EmailUnavailableError } from "@/lib/email";
import { randomBytes, createHash } from "node:crypto";

export const runtime = "nodejs";

/** How long an emailed reset link stays usable. */
const TTL_MINUTES = 30;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * POST /api/auth/forgot — start a password reset.
 *
 * Always answers 200 with the same message whether or not the address
 * exists, so the endpoint cannot be used to enumerate accounts. The reset
 * token is stored hashed; the raw value only ever appears in the emailed
 * link. Rate limited per IP because each call sends mail.
 */
export const POST = handler(async (req: NextRequest) => {
  if (!(await rateLimit(clientKey(req, "forgot"), 5, 15 * 60_000))) {
    return rateLimitResponse(15 * 60_000);
  }

  const { email } = await readJson(req, forgotPasswordSchema);

  // Identical answer whether or not the address exists — this endpoint must
  // never confirm which emails are registered. `configured` is included on
  // every path for the same reason: if it only appeared for real accounts,
  // the field itself would be the oracle.
  const generic = {
    ok: true,
    configured: true,
    message: "If that address has an account, a reset link is on its way.",
  };

  // Bail before writing anything when there is no way to deliver the link —
  // a token nobody can receive is just litter in the table.
  if (!isEmailConfigured()) {
    return ok({
      ok: true,
      configured: false,
      message:
        "Email sending is not configured yet, so no link was sent. Set RESEND_API_KEY to enable it.",
    });
  }

  const user = await queryOne<{ id: string; display_name: string | null }>(
    `SELECT u.id, p.display_name
       FROM users u
       LEFT JOIN profiles p ON p.user_id = u.id
      WHERE lower(u.email) = ?1`,
    [email],
  );
  // Unknown address: same response, nothing to do.
  if (!user) return ok(generic);

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TTL_MINUTES * 60_000).toISOString();

  await execute(
    `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
     VALUES (?1, ?2, ?3, ?4, datetime('now'))`,
    [`reset_${randomBytes(12).toString("hex")}`, user.id, hashToken(token), expiresAt],
  );

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || "";
  const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const displayName = user.display_name?.trim() || "there";

  try {
    const mail = passwordResetEmail({ displayName, resetUrl, expiresInMinutes: TTL_MINUTES });
    await sendMail({ to: email, ...mail });
  } catch (err) {
    if (err instanceof EmailUnavailableError) {
      // Configured check passed but the key turned out unusable — say so
      // rather than letting the student wait for a mail that never comes.
      console.error("[auth/forgot] email unavailable:", err.message);
      return ok({
        ok: true,
        configured: false,
        message: "The reset link could not be sent because email is not configured correctly.",
      });
    }
    // A send failure must not leak whether the account exists either.
    console.error("[auth/forgot] send failed:", err);
    return ok(generic);
  }

  return ok(generic);
});
