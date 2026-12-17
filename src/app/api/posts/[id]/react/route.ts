import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError } from "@/lib/api";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

const schema = z.object({
  reaction: z.enum(["like", "helpful", "insightful"]).default("like"),
});

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const post = await queryOne<{ id: string }>(`SELECT id FROM community_posts WHERE id = $1`, [id]);
  if (!post) throw new HttpError(404, "Post not found.", "not_found");

  const body = await readJson(req, schema);

  const existing = await queryOne(
    `SELECT reaction FROM post_reactions WHERE post_id = $1 AND user_id = $2`,
    [id, user.id],
  );

  if (existing) {
    if (existing.reaction === body.reaction) {
      await query(`DELETE FROM post_reactions WHERE post_id = $1 AND user_id = $2`, [id, user.id]);
      await query(
        `UPDATE community_posts SET reaction_count = GREATEST(0, reaction_count - 1) WHERE id = $1`,
        [id],
      );
      return ok({ reacted: false });
    }
    await query(
      `UPDATE post_reactions SET reaction = $3 WHERE post_id = $1 AND user_id = $2`,
      [id, user.id, body.reaction],
    );
    return ok({ reacted: true });
  }

  await query(
    `INSERT INTO post_reactions (post_id, user_id, reaction) VALUES ($1,$2,$3)`,
    [id, user.id, body.reaction],
  );
  await query(`UPDATE community_posts SET reaction_count = reaction_count + 1 WHERE id = $1`, [id]);
  return ok({ reacted: true });
});
