import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

const schema = z.object({ communityId: z.string().uuid() });

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "community-join"), 30, 60_000))) return rateLimitResponse();

  const { communityId } = await readJson(req, schema);
  const community = await queryOne<{ id: string; owner_id: string | null }>(
    `SELECT id, owner_id FROM communities WHERE id = ?1`,
    [communityId],
  );
  if (!community) throw new HttpError(404, "Community not found.", "not_found");

  const existing = await queryOne<{ role: string }>(
    `SELECT role FROM community_members WHERE community_id = ?1 AND user_id = ?2`,
    [communityId, user.id],
  );

  if (existing) {
    if (community.owner_id === user.id) {
      throw new HttpError(409, "You own this community — it can't be left.", "owner");
    }
    await query(`DELETE FROM community_members WHERE community_id = ?1 AND user_id = ?2`, [communityId, user.id]);
    await query(
      `UPDATE communities SET member_count = max(0, member_count - 1) WHERE id = ?1`,
      [communityId],
    );
    return ok({ joined: false });
  }

  await query(
    `INSERT INTO community_members (community_id, user_id, role) VALUES (?1,?2,'member')`,
    [communityId, user.id],
  );
  await query(`UPDATE communities SET member_count = member_count + 1 WHERE id = ?1`, [communityId]);
  return ok({ joined: true });
});
