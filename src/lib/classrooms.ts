/**
 * AI Classrooms — public, self-paced lessons taught by an AI teacher that
 * speaks Nigerian English and writes on the chalkboard as it talks.
 *
 * v1 architecture (deliberate): classrooms are public content pages, not
 * DO rooms — anyone (even signed-out visitors from search engines) can
 * join and learn instantly, on their own clock. Signed-in students can
 * ask the teacher questions; the teacher (Groq, Nigerian teacher persona)
 * answers in text, and the browser can read it aloud. The shared-realtime
 * broadcast classroom is a v2 step on the existing rooms infra.
 */
import { query, queryOne, execute } from "@/lib/db";
import { withCatalogFallback, snap } from "@/lib/catalog-fallback";
import { chat } from "@/lib/ai";

export type ClassroomMeta = {
  id: string;
  slug: string;
  title: string;
  description: string;
  teacher_name: string;
  subject: string;
  exam_slug: string;
  level: string;
  accent: string;
  audio_mode: "recorded" | "device" | string;
  duration_seconds: number;
  views: number;
};

export type LessonSegment = {
  position: number;
  heading: string;
  speech: string;
  board: string;
  audio_url: string | null;
  duration_ms: number;
};

export type ClassroomQuestion = {
  id: string;
  display_name: string;
  question: string;
  answer: string | null;
  created_at: string;
};

export async function listClassrooms(): Promise<(ClassroomMeta & { segments: number })[]> {
  return withCatalogFallback(
    () =>
      query<ClassroomMeta & { segments: number }>(
        `SELECT c.*, (SELECT count(*) FROM lesson_segments s WHERE s.classroom_id = c.id) AS segments
           FROM classrooms c
          WHERE c.is_published
          ORDER BY c.created_at DESC LIMIT 50`,
      ),
    () => snap.classrooms() as unknown as (ClassroomMeta & { segments: number })[],
    { emptyIsMiss: true },
  );
}

export async function getClassroom(slug: string): Promise<ClassroomMeta | null> {
  return withCatalogFallback(
    () => queryOne<ClassroomMeta>(`SELECT * FROM classrooms WHERE slug = ?1 AND is_published`, [slug]),
    () => snap.classroom(slug) as unknown as ClassroomMeta | null,
    { emptyIsMiss: true },
  );
}

export async function getSegments(classroomId: string): Promise<LessonSegment[]> {
  return withCatalogFallback(
    () =>
      query<LessonSegment>(
        `SELECT position, heading, speech, board, audio_url, duration_ms
           FROM lesson_segments WHERE classroom_id = ?1 ORDER BY position`,
        [classroomId],
      ),
    () => snap.lessonSegments(classroomId) as unknown as LessonSegment[],
    { emptyIsMiss: true },
  );
}

export async function getQuestions(classroomId: string, limit = 20): Promise<ClassroomQuestion[]> {
  return query<ClassroomQuestion>(
    `SELECT id, display_name, question, answer, created_at
       FROM classroom_questions WHERE classroom_id = ?1 AND answer IS NOT NULL
      ORDER BY created_at DESC LIMIT ?2`,
    [classroomId, limit],
  );
}

export async function countView(slug: string): Promise<void> {
  await execute(`UPDATE classrooms SET views = views + 1 WHERE slug = ?1`, [slug]).catch(() => undefined);
}

/**
 * Ask the teacher: Groq with a Nigerian teacher persona pinned to THIS
 * classroom's topic. Same classroom rules as the tutor — Nigerian English,
 * easy calculations (g = 10), textbook notation, no LaTeX.
 */
export async function askTeacher(input: {
  classroom: ClassroomMeta;
  segments: LessonSegment[];
  question: string;
}): Promise<string> {
  const facts = input.segments
    .map((s) => `${s.heading}: ${s.speech.slice(0, 900)}`)
    .join("\n---\n");
  const system = [
    `You are ${input.classroom.teacher_name}, a warm Nigerian secondary-school teacher taking an online StudyForge class titled "${input.classroom.title}" (${input.classroom.subject}${input.classroom.level ? `, for ${input.classroom.level} candidates` : ""}).`,
    "Answer the student's question in at most 6 short sentences.",
    "VERIFIED LESSON FACTS — this is the ONLY story content you may state:",
    facts,
    "Rules:",
    "- Ground every story fact in the verified facts above. If the answer is not there, say plainly that the class did not cover it — never invent characters, events or details.",
    "- Nigerian English, simple words, short sentences. Plain text only — no markdown, no asterisks, no LaTeX.",
    "- Easy calculations: g = 10 m/s2, clean numbers, textbook notation.",
    "- Be encouraging, like a teacher who wants the student to pass.",
  ].join("\n");
  const res = await chat({
    messages: [
      { role: "system", content: system },
      { role: "user", content: input.question },
    ],
    purpose: "tutor",
    temperature: 0.3,
    maxTokens: 500,
  });
  // Defense in depth: models occasionally slip markdown in anyway.
  return res.content
    .replace(/[*_#`]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 2000);
}
