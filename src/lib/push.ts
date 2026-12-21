/**
 * Server-side push fan-out: one call reaches every device of one user.
 *
 * The in-app bell row is the source of truth; this mirrors it to phones via
 * Web Push (our own RFC-exact crypto in web-push.ts — no third-party
 * service). Tapping the notification opens the `url` — the "thing the
 * notification tells you to do".
 *
 * Best-effort by design: a phone offline, a dead subscription, or push not
 * configured can never break the feature that triggered the notification.
 */
import { env } from "@/lib/env";
import { query, execute } from "@/lib/db";
import { sendWebPush } from "@/lib/web-push";

export type PushMessage = {
  title: string;
  body: string;
  /** In-app path the notification opens, e.g. "/planner". */
  url?: string;
  /** Replaces an earlier notification of the same kind in the phone's shade. */
  tag?: string;
};

export function isPushConfigured(): boolean {
  const e = env();
  return Boolean(e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY);
}

function baseUrl(): string {
  return (env().NEXT_PUBLIC_APP_URL || "https://studyforge.xyz").replace(/\/+$/, "");
}

/** Send to all of the user's devices. Returns true if any device accepted. */
export async function notifyPush(userId: string, msg: PushMessage): Promise<boolean> {
  try {
    if (!isPushConfigured()) return false;
    const subs = await query<{ endpoint: string; p256dh: string; auth: string }>(
      `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?1 LIMIT 20`,
      [userId],
    );
    if (!subs.length) return false;

    const keys = {
      publicKeyB64url: env().VAPID_PUBLIC_KEY,
      privateKeyJwkB64url: env().VAPID_PRIVATE_KEY,
      subject: env().VAPID_SUBJECT,
    };
    const url = new URL(msg.url ?? "/dashboard", baseUrl()).href;

    let any = false;
    for (const s of subs) {
      try {
        const r = await sendWebPush(s, { title: msg.title, body: msg.body, url, tag: msg.tag ?? "studyforge" }, keys);
        if (r.ok) {
          any = true;
          await execute(`UPDATE push_subscriptions SET last_success_at = datetime('now') WHERE endpoint = ?1`, [s.endpoint]).catch(
            () => undefined,
          );
        } else if (r.gone) {
          // Push service says the subscription is gone (app removed / browser
          // rotated it) — prune so we never send to it again.
          await execute(`DELETE FROM push_subscriptions WHERE endpoint = ?1`, [s.endpoint]).catch(() => undefined);
        }
      } catch {
        /* one device failing never blocks the others */
      }
    }
    return any;
  } catch {
    return false;
  }
}
