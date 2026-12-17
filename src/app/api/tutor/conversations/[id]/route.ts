import { NextRequest } from "next/server";
import { handler, ok, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

export const GET = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const conversation = await queryOne<{
    id: string;
    title: string;
    context_type: string;
    context_id: string | null;
    updated_at: Date;
  }>(
    `SELECT id, title, context_type, context_id, updated_at
       FROM ai_conversations WHERE id = ?1 AND user_id = ?2`,
    [id, user.id],
  );
  if (!conversation) throw new HttpError(404, "Conversation not found.", "not_found");

  const messages = await query<{
    id: string;
    role: string;
    content: string;
    provider: string | null;
    created_at: Date;
  }>(
    `SELECT id, role, content, provider, created_at
       FROM ai_messages WHERE conversation_id = ?1
      ORDER BY created_at ASC`,
    [id],
  );

  return ok({ conversation, messages });
});

export const DELETE = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;
  await query(`DELETE FROM ai_conversations WHERE id = ?1 AND user_id = ?2`, [id, user.id]);
  return ok({ ok: true });
});
