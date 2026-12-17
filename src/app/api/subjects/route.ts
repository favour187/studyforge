import { handler, ok, HttpError } from "@/lib/api";
import { listSubjects } from "@/lib/exams";
import { getCurrentUser } from "@/lib/auth";

export const runtime = "nodejs";

export const GET = handler(async (req) => {
  const examId = req.nextUrl.searchParams.get("examId");
  if (!examId) throw new HttpError(400, "examId is required.", "missing_param");
  const user = await getCurrentUser();
  const subjects = await listSubjects(examId, user?.id);
  return ok({ subjects });
});
