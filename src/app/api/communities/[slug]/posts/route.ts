import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { postCreateSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

export const GET = handler(async (req: NextRequest, ctx: { params: Promise<{ slug: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { slug } = await ctx.params;

  const community = await queryOne<{
    id: string; slug: string; name: string; description: string | null; kind: string;
    colour: string; member_count: number; post_count: number; joined: boolean; role: string | null;
  }>(
    `SELECT c.id, c.slug, c.name, c.description, c.kind, c.colour, c.member_count, c.post_count,
            EXISTS(SELECT 1 FROM community_members m WHERE m.community_id = c.id AND m.user_id = ?1) AS joined,
            (SELECT role FROM community_members m WHERE m.community_id = c.id AND m.user_id = ?1) AS role
       FROM communities c WHERE c.slug = ?2 OR CAST(c.id AS TEXT) = ?2`,
    [user.id, slug],
  );
  if (!community) throw new HttpError(404, "Community not found.", "not_found");

  const sort = req.nextUrl.searchParams.get("sort") ?? "latest";

  const posts = await query<{
    id: string;
    kind: string;
    title: string;
    body: string;
    resource_url: string | null;
    pinned: boolean;
    reply_count: number;
    reaction_count: number;
    created_at: Date;
    author_id: string | null;
    author_name: string | null;
    author_avatar: string | null;
    reacted: boolean;
    comment_count: number;
  }>(
    `SELECT p.id, p.kind, p.title, p.body, p.resource_url, p.pinned, p.reply_count, p.reaction_count,
            p.created_at, p.author_id, pr.display_name AS author_name, pr.avatar_url AS author_avatar,
            EXISTS(SELECT 1 FROM post_reactions r WHERE r.post_id = p.id AND r.user_id = ?1) AS reacted,
            (SELECT count(*) FROM post_comments c WHERE c.post_id = p.id) AS comment_count
       FROM community_posts p
       LEFT JOIN profiles pr ON pr.user_id = p.author_id
      WHERE p.community_id = ?2
      ORDER BY p.pinned DESC, ${sort === "top" ? "p.reaction_count DESC, p.created_at DESC" : "p.created_at DESC"}
      LIMIT 50`,
    [user.id, community.id],
  );

  return ok({ community, posts });
});

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ slug: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "posts"), 10, 60_000))) return rateLimitResponse();
  const { slug } = await ctx.params;

  const community = await queryOne<{ id: string }>(`SELECT id FROM communities WHERE slug = ?1 OR CAST(id AS TEXT) = ?1`, [slug]);
  if (!community) throw new HttpError(404, "Community not found.", "not_found");

  const member = await queryOne(
    `SELECT 1 FROM community_members WHERE community_id = ?1 AND user_id = ?2`,
    [community.id, user.id],
  );
  if (!member) throw new HttpError(403, "Join the community before posting.", "not_member");

  const body = await readJson(req, postCreateSchema);
  if (body.communityId !== community.id) {
    throw new HttpError(400, "Post does not belong to this community.", "mismatch");
  }

  const row = await queryOne<{ id: string }>(
    `INSERT INTO community_posts (community_id, author_id, kind, title, body, resource_url)
     VALUES (?1,?2,?3,?4,?5,?6) RETURNING id`,
    [
      community.id,
      user.id,
      body.kind,
      body.title,
      body.body,
      body.resourceUrl && body.resourceUrl.length > 0 ? body.resourceUrl : null,
    ],
  );
  if (!row) throw new HttpError(500, "Could not publish the post.");
  await query(`UPDATE communities SET post_count = post_count + 1 WHERE id = ?1`, [community.id]);

  return created({ postId: row.id });
});
