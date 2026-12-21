import { NextRequest } from "next/server";
import { handler, ok, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { neonQuery, isNeonConfigured } from "@/lib/failover";

export const runtime = "nodejs";

/**
 * Apply idempotent mirror DDL through the worker's own Neon connection.
 * The NEON_URL secret is write-only, so mirror schema changes that can't
 * wait for a local script run go through here (SF_INTERNAL_TOKEN bearer,
 * same as the other admin routes). Statements must be safe to re-run.
 */
export const POST = handler(async (req: NextRequest) => {
  const expected = process.env.SF_INTERNAL_TOKEN?.trim();
  const presented = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!expected || presented !== expected) throw new HttpError(401, "Admin token required.", "forbidden");
  if (!(await rateLimit(clientKey(req, "admin-neon-migrate"), 4, 300_000))) return rateLimitResponse(300_000);
  if (!isNeonConfigured()) return ok({ applied: 0, reason: "neon-not-configured" });

  // 011: push_subscriptions (no FK — the mirror has no users cascade path)
  const statements = [
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  last_success_at TEXT
)`,
    `CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id)`,
  ];
  for (const sql of statements) await neonQuery(sql);
  return ok({ applied: statements.length });
});
