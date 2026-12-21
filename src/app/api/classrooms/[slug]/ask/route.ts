import { NextRequest } from "next/server";
import { handler, ok, readJson, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { z } from "zod";
import { getClassroom, getSegments, askTeacher } from "@/lib/classrooms";
import { execute } from "@/lib/db";
import { AiUnavailableError } from "@/lib/ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const askSchema = z.object({
  question: z.string().trim().min(5).max(1000),
});

/**
 * Ask the AI teacher a question inside a public classroom. Signed-in only
 * (keeps spam out); the question and answer are stored and shown publicly —
 * students learn from each other's questions.
 */
export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ slug: string }> }) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in to ask the teacher.", "unauthenticated");
  if (!(await rateLimit(clientKey(req, "classroom-ask"), 6, 300_000))) return rateLimitResponse(300_000);

  const { slug } = await ctx.params;
  const classroom = await getClassroom(slug);
  if (!classroom) throw new HttpError(404, "Classroom not found.", "not_found");

  const body = await readJson(req, askSchema);
  const segments = await getSegments(classroom.id);

  let answer: string;
  try {
    answer = await askTeacher({ classroom, segments, question: body.question });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      throw new HttpError(503, "The teacher cannot answer right now — try again shortly.", "ai_unavailable");
    }
    throw err;
  }

  const id = crypto.randomUUID();
  await execute(
    `INSERT INTO classroom_questions (id, classroom_id, user_id, display_name, question, answer)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    [id, classroom.id, user.id, user.displayName || "Student", body.question, answer],
  );

  return ok({ id, question: body.question, answer, displayName: user.displayName || "Student" });
});
