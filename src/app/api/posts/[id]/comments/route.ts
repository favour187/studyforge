import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { commentCreateSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { notifyPush } from "@/lib/push";

export const runtime = "nodejs";

export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const comments = await query<{
    id: string; body: string; created_at: Date;
    author_id: string | null; author_name: string | null; author_avatar: string | null;
  }>(
    `SELECT c.id, c.body, c.created_at, c.author_id,
            pr.display_name AS author_name, pr.avatar_url AS author_avatar
       FROM post_comments c
       LEFT JOIN profiles pr ON pr.user_id = c.author_id
      WHERE c.post_id = ?1
      ORDER BY c.created_at ASC
      LIMIT 200`,
    [id],
  );
  return ok({ comments });
});

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "comments"), 20, 60_000))) return rateLimitResponse();
  const { id } = await ctx.params;

  const post = await queryOne<{ id: string; author_id: string | null; community_id: string }>(
    `SELECT id, author_id, community_id FROM community_posts WHERE id = ?1`, [id],
  );
  if (!post) throw new HttpError(404, "Post not found.", "not_found");

  const member = await queryOne(
    `SELECT 1 FROM community_members WHERE community_id = ?1 AND user_id = ?2`,
    [post.community_id, user.id],
  );
  if (!member) throw new HttpError(403, "Join the community to comment.", "not_member");

  const body = await readJson(req, commentCreateSchema);
  const row = await queryOne<{ id: string }>(
    `INSERT INTO post_comments (post_id, author_id, body) VALUES (?1,?2,?3) RETURNING id`,
    [id, user.id, body.body],
  );
  if (!row) throw new HttpError(500, "Could not post the comment.");
  await query(`UPDATE community_posts SET reply_count = reply_count + 1 WHERE id = ?1`, [id]);

  // Notify the post author (not yourself)
  if (post.author_id && post.author_id !== user.id) {
    const postTitle = await queryOne<{ title: string }>(`SELECT title FROM community_posts WHERE id = ?1`, [id]);
    await query(
      `INSERT INTO notifications (user_id, type, title, body, href, data)
       VALUES (?1,'community_reply','New reply to your post',?2,?3,?4)`,
      [
        post.author_id,
        `${user.displayName} commented: ${body.body.slice(0, 120)}`,
        `/communities#${id}`,
        JSON.stringify({ postId: id }),
      ],
    );
    await notifyPush(post.author_id, {
      title: "New reply to your post",
      body: `${user.displayName} commented: ${body.body.slice(0, 120)}`,
      url: `/communities#${id}`,
    });
    void postTitle;
  }

  return created({ commentId: row.id });
});
