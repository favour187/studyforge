import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { execute } from "@/lib/db";

export const runtime = "nodejs";

/**
 * Register THIS device for phone notifications. The browser creates the
 * subscription (endpoint + keys) locally; we just store it against the
 * signed-in user. Upsert by endpoint, so re-subscribing or switching
 * account on the same device is clean.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, `pushsub:${user.id}`), 10, 60_000))) return rateLimitResponse();

  const body = await readJson(req, pushSubscribeSchema);
  await execute(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
    [
      crypto.randomUUID(),
      user.id,
      body.endpoint,
      body.p256dh,
      body.auth,
      req.headers.get("user-agent")?.slice(0, 200) ?? null,
    ],
  );
  return ok({ subscribed: true });
});

/** Forget this device's subscription (Settings → turn off notifications). */
export const DELETE = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const body = await readJson(req, pushUnsubscribeSchema);
  await execute(`DELETE FROM push_subscriptions WHERE endpoint = ?1 AND user_id = ?2`, [body.endpoint, user.id]);
  return ok({ unsubscribed: true });
});
