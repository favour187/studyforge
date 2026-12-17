import { handler, ok } from "@/lib/api";
import { listExams, listSubjects, getExamBySlug } from "@/lib/exams";
import { HttpError } from "@/lib/api";

export const runtime = "nodejs";

export const GET = handler(async (req) => {
  const slug = req.nextUrl.searchParams.get("slug");
  if (slug) {
    const exam = await getExamBySlug(slug);
    if (!exam) throw new HttpError(404, "Examination not found.", "not_found");
    const subjects = await listSubjects(exam.id);
    return ok({ exam, subjects });
  }
  const exams = await listExams();
  return ok({ exams });
});
