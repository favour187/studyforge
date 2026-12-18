import { NextRequest } from "next/server";
import { handler, ok, created, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { communityCreateSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "community"
  );
}

export const GET = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const scope = req.nextUrl.searchParams.get("scope") ?? "all";

  if (scope === "mine") {
    const rows = await query<{
      id: string; slug: string; name: string; description: string | null; kind: string;
      colour: string; member_count: number; post_count: number; role: string;
    }>(
      `SELECT c.id, c.slug, c.name, c.description, c.kind, c.colour, c.member_count, c.post_count, m.role
         FROM community_members m
         JOIN communities c ON c.id = m.community_id
        WHERE m.user_id = ?1
        ORDER BY c.member_count DESC`,
      [user.id],
    );
    return ok({ communities: rows });
  }

  const rows = await query<{
    id: string; slug: string; name: string; description: string | null; kind: string;
    colour: string; member_count: number; post_count: number; joined: boolean; latest_post: string | null;
  }>(
    `SELECT c.id, c.slug, c.name, c.description, c.kind, c.colour, c.member_count, c.post_count,
            EXISTS(SELECT 1 FROM community_members m WHERE m.community_id = c.id AND m.user_id = ?1) AS joined,
            (SELECT substr(p.title, 1, 90) FROM community_posts p WHERE p.community_id = c.id ORDER BY p.created_at DESC LIMIT 1) AS latest_post
       FROM communities c
      ORDER BY c.member_count DESC, c.post_count DESC`,
    [user.id],
  );
  return ok({ communities: rows });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "communities"), 5, 60_000))) return rateLimitResponse();

  const body = await readJson(req, communityCreateSchema);

  let slug = slugify(body.name);
  const clash = await queryOne(`SELECT 1 FROM communities WHERE slug = ?1`, [slug]);
  if (clash) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

  const row = await queryOne<{ id: string; slug: string }>(
    `INSERT INTO communities (slug, name, description, kind, exam_id, subject_id, owner_id)
     VALUES (?1,?2,?3,?4,?5,?6,?7) RETURNING id, slug`,
    [slug, body.name, body.description ?? null, body.kind, body.examId ?? null, body.subjectId ?? null, user.id],
  );
  if (!row) throw new HttpError(500, "Could not create the community.");

  await query(
    `INSERT INTO community_members (community_id, user_id, role) VALUES (?1,?2,'owner')`,
    [row.id, user.id],
  );
  await query(`UPDATE communities SET member_count = member_count + 1 WHERE id = ?1`, [row.id]);

  return created({ community: row });
});
