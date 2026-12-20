import { NextRequest } from "next/server";
import { z } from "zod";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { AiUnavailableError } from "@/lib/ai";
import { generateRecap } from "@/lib/room-ai";

/**
 * The AI class assistant. `recap` reads the recent chat + board text and
 * posts a study recap into the room chat as a system message signed
 * "StudyForge AI". Anyone who can read the room may ask for one.
 */
export const runtime = "nodejs";
export const maxDuration = 60;

const bodySchema = z.object({ action: z.literal("recap") });

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  const { id } = await ctx.params;
  if (!(await rateLimit(clientKey(req, `ai-room:${user.id}`), 6, 300_000))) {
    return rateLimitResponse(300_000);
  }
  await readJson(req, bodySchema);

  const room = await queryOne<{ id: string; name: string; archived_at: string | null; visibility: string }>(
    `SELECT id, name, archived_at, visibility FROM study_rooms WHERE id = ?1`,
    [id],
  );
  if (!room || room.archived_at) throw new HttpError(404, "Room not found.", "not_found");

  const me = await queryOne<{ status: string }>(
    `SELECT status FROM room_participants WHERE room_id = ?1 AND user_id = ?2`,
    [id, user.id],
  );
  if (room.visibility !== "public" && me?.status !== "active") {
    throw new HttpError(403, "Join the room before asking the AI.", "forbidden");
  }

  try {
    const message = await generateRecap(id, room.name);
    return ok({ message });
  } catch (err) {
    if (err instanceof AiUnavailableError) throw new HttpError(503, err.message, "ai_unavailable");
    if (err instanceof Error && err.message === "nothing-to-recap") {
      throw new HttpError(400, "There is nothing to recap yet — say something in the chat first.", "nothing_to_recap");
    }
    throw err;
  }
});
