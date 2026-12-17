import { handler, ok } from "@/lib/api";
import { getCurrentUser, readSessionToken, revokeSession, clearSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";

export const GET = handler(async () => {
  const user = await getCurrentUser();
  return ok({ user });
});

export const POST = handler(async () => {
  const token = await readSessionToken();
  if (token) await revokeSession(token);
  await clearSessionCookie();
  return ok({ ok: true });
});
