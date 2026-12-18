import { NextRequest } from "next/server";
import { created, handler, HttpError, rateLimit, rateLimitResponse, readJson } from "@/lib/api";
import { coachPlanSchema } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth";
import { query, queryOne, withTransaction } from "@/lib/db";
import { chat, AiUnavailableError, type AiMessage } from "@/lib/ai";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/coach/plan — have the model rebuild today's tasks around the
 * student's actual weak areas.
 *
 * Completed tasks are never touched; only open ones in the active plan are
 * replaced, so finishing work stays finished. The model returns plain JSON,
 * which is parsed defensively — a malformed reply fails the request rather
 * than wiping someone's plan.
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");
  if (!(await rateLimit(`coach:${user.id}`, 6, 60_000))) return rateLimitResponse();

  const { goal } = await readJson(req, coachPlanSchema);

  const plan = await queryOne<{ id: string; title: string }>(
    `SELECT id, title FROM study_plans
      WHERE user_id = ?1 AND status = 'active' AND archived_at IS NULL
      ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );
  if (!plan) throw new HttpError(404, "Create a study plan first.", "no_plan");

  const [weakSubjects, weakTopics, openTasks, upcoming] = await Promise.all([
    query<{ subject_name: string; total: number; correct: number; percent: number }>(
      `SELECT s.name AS subject_name, count(*) AS total, sum(qa.is_correct) AS correct,
              ROUND(100.0 * sum(qa.is_correct) / count(*), 1) AS percent
         FROM question_attempts qa JOIN subjects s ON s.id = qa.subject_id
        WHERE qa.user_id = ?1 GROUP BY s.id HAVING count(*) >= 3
        ORDER BY percent ASC LIMIT 5`,
      [user.id],
    ),
    query<{ topic_name: string; subject_name: string; total: number; percent: number }>(
      `SELECT t.name AS topic_name, s.name AS subject_name, count(*) AS total,
              ROUND(100.0 * sum(qa.is_correct) / count(*), 1) AS percent
         FROM question_attempts qa
         JOIN topics t ON t.id = qa.topic_id
         JOIN subjects s ON s.id = qa.subject_id
        WHERE qa.user_id = ?1 GROUP BY t.id HAVING count(*) >= 3
        ORDER BY percent ASC LIMIT 5`,
      [user.id],
    ),
    query<{ id: string; title: string; scheduled_date: string; duration_minutes: number }>(
      `SELECT id, title, scheduled_date, duration_minutes FROM plan_tasks
        WHERE plan_id = ?1 AND status != 'done'
        ORDER BY scheduled_date, start_time LIMIT 20`,
      [plan.id],
    ),
    query<{ id: string; title: string; status: string }>(
      `SELECT id, title, status FROM plan_tasks
        WHERE plan_id = ?1 AND status = 'done' ORDER BY completed_at DESC LIMIT 5`,
      [plan.id],
    ),
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const system: AiMessage = {
    role: "system",
    content: [
      "You are the StudyForge study coach for Nigerian exam students (JAMB, WAEC, NECO, NABTEB, IJMB, JUPEB, Post-UTME).",
      "Rewrite the student's open study tasks so they attack their weakest subjects and topics first.",
      "Rules:",
      "- Return ONLY a JSON array, no prose, no code fences.",
      "- Each item: {\"title\": string (max 70 chars), \"subjectName\": string, \"minutes\": number (15-120), \"kind\": \"read\"|\"practice\"|\"revise\"|\"mock\"}.",
      "- Between 3 and 6 items, ordered most important first.",
      "- Titles must be concrete and doable today, e.g. \"20 past questions on Stoichiometry\".",
      "- Use the weak areas given. If none, keep the student's existing focus.",
    ].join("\n"),
  };
  const userMsg: AiMessage = {
    role: "user",
    content: JSON.stringify({
      weakSubjects,
      weakTopics,
      openTasks,
      alreadyDone: upcoming,
      goal: goal ?? null,
      horizonDays: 7,
    }),
  };

  // Models occasionally wrap or annotate the JSON, so parse first and, only if
  // that fails, ask once more with a hard reminder of the shape.
  let parsed: TaskDraft[] | null = null;
  try {
    const res = await chat({
      messages: [system, userMsg],
      temperature: 0.4,
      maxTokens: 900,
      purpose: "generate",
    });
    parsed = parseTaskList(res.content);

    if (!parsed) {
      const retry = await chat({
        messages: [
          system,
          userMsg,
          { role: "assistant", content: "I will reply with only a JSON array." },
          { role: "user", content: "Reply now with ONLY the JSON array. No prose, no markdown fence." },
        ],
        temperature: 0,
        maxTokens: 900,
        purpose: "generate",
      });
      parsed = parseTaskList(retry.content);
    }
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      throw new HttpError(503, "The coach is offline right now. Try again shortly.", "ai_unavailable");
    }
    throw err;
  }

  if (!parsed || parsed.length === 0) {
    throw new HttpError(502, "The coach returned an unusable plan. Try again.", "bad_plan");
  }

  const subjects = await query<{ id: string; name: string }>(
    `SELECT id, name FROM subjects WHERE exam_id IN
       (SELECT exam_id FROM study_plans WHERE id = ?1)`,
    [plan.id],
  );
  const byName = new Map(subjects.map((s) => [s.name.toLowerCase(), s.id]));

  const result = await withTransaction(async (tx) => {
    // Keep everything already finished; replace only what is still open.
    await tx.query(`DELETE FROM plan_tasks WHERE plan_id = ?1 AND status != 'done'`, [plan.id]);
    let inserted = 0;
    for (const [i, t] of parsed.entries()) {
      const subjectId = byName.get((t.subjectName ?? "").toLowerCase()) ?? null;
      await tx.query(
        `INSERT INTO plan_tasks
           (id, plan_id, user_id, title, kind, scheduled_date, duration_minutes, subject_id, status, notes)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'planned', ?9)`,
        [
          randomUUID(),
          plan.id,
          user.id,
          t.title.slice(0, 120),
          normaliseKind(t.kind),
          shiftDays(today, Math.min(i, 6)),
          Math.max(15, Math.min(120, Number(t.minutes) || 45)),
          subjectId,
          "Rebuilt by the AI coach from your recent accuracy.",
        ],
      );
      inserted += 1;
    }
    return inserted;
  });

  return created({ ok: true, tasks: result, planId: plan.id });
});

type TaskDraft = { title: string; subjectName?: string; minutes?: number; kind?: string };

/** Tolerate prose/fences around the array; reject anything unparseable. */
function parseTaskList(raw: string): TaskDraft[] | null {
  const stripFences = raw.replace(/```(?:json)?/gi, "").trim();
  const candidates: string[] = [raw, stripFences];

  // Whatever the model wrapped it in, the array is in there somewhere.
  for (const src of [raw, stripFences]) {
    const start = src.indexOf("[");
    const end = src.lastIndexOf("]");
    if (start >= 0 && end > start) candidates.push(src.slice(start, end + 1));
  }

  // Also accept {"tasks":[…]} / {"plan":[…]} style envelopes.
  try {
    const obj = JSON.parse(stripFences);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      for (const v of Object.values(obj as Record<string, unknown>)) {
        if (Array.isArray(v)) candidates.push(JSON.stringify(v));
      }
    }
  } catch {
    /* not an object; the array slices above still apply */
  }

  for (const c of candidates) {
    try {
      const v = JSON.parse(c);
      if (Array.isArray(v)) {
        const items = v.filter(
          (x): x is TaskDraft =>
            !!x && typeof x === "object" && typeof (x as TaskDraft).title === "string",
        );
        if (items.length > 0) return items.slice(0, 6);
      }
    } catch {
      /* try the next shape */
    }
  }
  return null;
}

/** plan_tasks.kind is CHECKed against read|practice|revise|mock. */
function normaliseKind(v: unknown): string {
  const s = String(v ?? "").toLowerCase();
  if (s === "read" || s === "reading") return "read";
  if (s === "revise" || s === "revision" || s === "review") return "revise";
  if (s === "mock" || s === "test" || s === "exam") return "mock";
  return "practice";
}

function shiftDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
