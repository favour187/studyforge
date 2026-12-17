import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError } from "@/lib/api";
import { notificationReadSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

export const GET = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const unreadOnly = req.nextUrl.searchParams.get("unreadOnly") === "1";
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit") ?? 30) || 30, 100);

  const params: unknown[] = [user.id, String(limit)];
  let filter = "";
  if (unreadOnly) {
    filter = "AND n.read_at IS NULL";
  }

  const [notifications, total] = await Promise.all([
    query<{
      id: string;
      type: string;
      title: string;
      body: string;
      href: string | null;
      read_at: Date | null;
      created_at: Date;
    }>(
      `SELECT n.id, n.type, n.title, n.body, n.href, n.read_at, n.created_at
         FROM notifications n
        WHERE n.user_id = ?1 ${filter}
        ORDER BY n.created_at DESC
        LIMIT ?2`,
      params,
    ),
    queryOne<{ c: number }>(
      `SELECT count(*) AS c FROM notifications WHERE user_id = ?1 AND read_at IS NULL`,
      [user.id],
    ),
  ]);

  return ok({ notifications, total: total?.c ?? 0 });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const body = await readJson(req, notificationReadSchema);
  if (body.all) {
    await query(
      `UPDATE notifications SET read_at = datetime('now') WHERE user_id = ?1 AND read_at IS NULL`,
      [user.id],
    );
  } else if (body.ids && body.ids.length > 0) {
    await query(
      `UPDATE notifications SET read_at = datetime('now')
        WHERE user_id = ?1 AND id IN (SELECT value FROM json_each(?2)) AND read_at IS NULL`,
      [user.id, JSON.stringify(body.ids)],
    );
  }
  return ok({ ok: true });
});
