/**
 * Transactional email, sent through Resend.
 *
 * Provider-independent by design: `sendMail` is the only entry point, and it
 * degrades to a clear error rather than throwing when the key is absent, so
 * the rest of the app never has to know whether email is configured.
 *
 * Configure `RESEND_API_KEY` (and optionally `EMAIL_FROM`) — until then
 * `isEmailConfigured()` is false and callers can fall back to their own path.
 */

const API_URL = "https://api.resend.com/emails";

type SendInput = {
  to: string;
  subject: string;
  /** Plain text body — links must be readable when copied out of the mail. */
  text: string;
  html?: string;
};

export class EmailUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailUnavailableError";
  }
}

/** The key the worker secret / .env.local supplies. */
function apiKey(): string | null {
  const key = process.env.RESEND_API_KEY?.trim();
  // A placeholder is worse than nothing: it makes Resend reject with 401 and
  // hides the real "not configured" state from callers.
  if (!key || key.startsWith("YOUR_") || key === "re_placeholder") return null;
  return key;
}

export function isEmailConfigured(): boolean {
  return apiKey() !== null;
}

/**
 * Where mail comes from. Resend only delivers to arbitrary recipients once a
 * domain is verified, so the default stays the account address until the
 * operator sets a verified sending domain.
 */
function fromAddress(): string {
  return process.env.EMAIL_FROM?.trim() || "StudyForge <onboarding@resend.dev>";
}

export async function sendMail(input: SendInput): Promise<{ id: string }> {
  const key = apiKey();
  if (!key) {
    throw new EmailUnavailableError(
      "Email is not configured. Set RESEND_API_KEY to send messages.",
    );
  }

  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromAddress(),
      to: [input.to],
      subject: input.subject,
      text: input.text,
      ...(input.html ? { html: input.html } : {}),
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json().catch(() => ({}))) as { id?: string };
  return { id: data.id ?? "" };
}

/** The mail a student receives when they ask to reset their password. */
export function passwordResetEmail(opts: {
  displayName: string;
  resetUrl: string;
  expiresInMinutes: number;
}): { subject: string; text: string; html: string } {
  const subject = "Reset your StudyForge password";
  const text = [
    `Hi ${opts.displayName},`,
    "",
    "A password reset was requested for your StudyForge account.",
    `Reset password: ${opts.resetUrl}`,
    "",
    `This link expires in ${opts.expiresInMinutes} minutes and works once. If this wasn't you, no action is needed — your password is unchanged.`,
    "",
    "— StudyForge",
  ].join("\n");

  const escape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const html = `
<!doctype html>
<html lang="en">
  <body style="margin:0;background:#F8FAFC;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#0F172A">
    <div style="max-width:520px;margin:0 auto;padding:32px 20px">
      <div style="font-size:20px;font-weight:700;color:#4338CA">StudyForge</div>
      <div style="background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:24px;margin-top:16px">
        <h1 style="margin:0 0 12px;font-size:17px">Reset your password</h1>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155">
          We received a request to reset your password. Set a new one below.
        </p>
        <a href="${escape(opts.resetUrl)}"
           style="display:inline-block;background:#4338CA;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:600;font-size:14px">
          Choose a new password
        </a>
        <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#64748B">
          The link expires in ${opts.expiresInMinutes} minutes and works once.
          If this wasn't you, ignore this email.
        </p>
      </div>
      <p style="font-size:12px;color:#94A3B8;margin-top:16px">
        StudyForge · exam prep for JAMB, WAEC, NECO & more
      </p>
    </div>
  </body>
</html>`.trim();

  return { subject, text, html };
}
