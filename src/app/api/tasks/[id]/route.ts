import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError } from "@/lib/api";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export const runtime = "nodejs";

const patchSchema = z
  .object({
    completed: z.boolean(),
  })
  .partial();

/** Complete / uncomplete / update a task. */
export const PATCH = handler(async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;
  const body = await readJson(req, patchSchema);

  const task = await queryOne<{ id: string }>(`SELECT id FROM plan_tasks WHERE id = ?1 AND user_id = ?2`, [id, user.id]);
  if (!task) throw new HttpError(404, "Task not found.", "not_found");

  if (body.completed !== undefined) {
    await query(
      `UPDATE plan_tasks
          SET status = CASE WHEN ?2 THEN 'done' ELSE 'planned' END,
              completed_at = CASE WHEN ?2 THEN datetime('now') ELSE NULL END
        WHERE id = ?1`,
      [id, body.completed],
    );
    if (body.completed) {
      // Award experience + streak for finishing a planned task
      await query(
        `UPDATE profiles SET experience = experience + 10, streak_days = max(1, streak_days)
          WHERE user_id = ?1`,
        [user.id],
      );
    }
  }

  return ok({ ok: true });
});

/** Delete a task. */
export const DELETE = handler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;

  const task = await queryOne<{ id: string }>(`SELECT id FROM plan_tasks WHERE id = ?1 AND user_id = ?2`, [id, user.id]);
  if (!task) throw new HttpError(404, "Task not found.", "not_found");

  await query(`DELETE FROM plan_tasks WHERE id = ?1`, [id]);
  return ok({ ok: true });
});
