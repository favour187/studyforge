/**
 * Live AI class scheduler.
 *
 * Runs from the hourly cron (and from the admin control route for testing):
 *   1. ensure  — there is always a coming class every day (4pm Lagos)
 *   2. notify  — students whose profile subjects match get an in-app
 *                notification + a phone push a short while before class
 *   3. start   — at class time, the Durable Object takes over: the teacher
 *                speaks segment by segment and writes on the room whiteboard
 *
 * The class room is created when the class is SCHEDULED, so it appears in
 * the public rooms list hosted by the AI teacher (never by a student) and
 * the join link works from the moment students are notified.
 */
import { query, queryOne, execute, getBoundEnv } from "@/lib/db";
import { generateLessonScript, LESSON_BANK } from "@/lib/lesson-generator";
import { notifyPush } from "@/lib/push";

/** Stable identity of the AI teacher "user" (host of class rooms). */
export const AI_TEACHER_USER_ID = "9f1c2a54-7b0d-5e4f-8a3b-2c6d9e0f1a2b";
export const AI_TEACHER_EMAIL = "ai-teacher@studyforge.xyz";

const CLASS_HOUR_UTC = 15; // 4pm Lagos (UTC+1), after school
const NOTIFY_LEAD_MINUTES = 75; // notify on the cron pass before class

function codeAlphabet(): string {
  // Unambiguous characters only (no 0/O, 1/I) — codes are shared by voice.
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

async function createClassRoom(subjectId: string | null, subjectName: string, topic: string): Promise<string> {
  const name = `${subjectName} class — ${topic}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = codeAlphabet();
    try {
      const row = await queryOne<{ id: string }>(
        `INSERT INTO study_rooms (id, code, name, description, owner_id, subject_id, visibility, max_participants)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'public', 50) RETURNING id`,
        [
          crypto.randomUUID(),
          code,
          name,
          "Live class taught by an AI teacher — join and listen, watch the board, ask questions.",
          AI_TEACHER_USER_ID,
          subjectId,
        ],
      );
      if (row) return row.id;
    } catch {
      /* code collision — try another */
    }
  }
  throw new Error("room_code_collision");
}

async function resolveSubject(subjectName: string): Promise<{ id: string | null }> {
  const row = await queryOne<{ id: string }>(
    `SELECT s.id FROM subjects s JOIN examinations e ON e.id = s.exam_id
      WHERE lower(s.name) = lower(?1) AND e.slug IN ('jamb','waec') ORDER BY e.slug LIMIT 1`,
    [subjectName],
  );
  return { id: row?.id ?? null };
}

export type SchedulerReport = {
  ensured: number;
  notified: number;
  pushed: number;
  started: number;
  errors: string[];
};

/** One full pass. Safe to run repeatedly; every step is idempotent. */
export async function runClassScheduler(): Promise<SchedulerReport> {
  const out: SchedulerReport = { ensured: 0, notified: 0, pushed: 0, started: 0, errors: [] };

  // 1. ensure a class is coming every day
  try {
    out.ensured = await ensureUpcomingClasses();
  } catch (err) {
    out.errors.push(`ensure: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 2. notify ahead of time
  try {
    const n = await notifyUpcomingClasses();
    out.notified = n.notified;
    out.pushed = n.pushed;
  } catch (err) {
    out.errors.push(`notify: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 3. start classes whose time has come
  try {
    out.started = await startDueClasses();
  } catch (err) {
    out.errors.push(`start: ${err instanceof Error ? err.message : String(err)}`);
  }
  return out;
}

/** Top up so the next 7 days each have one class (16:00 Africa/Lagos). */
async function ensureUpcomingClasses(): Promise<number> {
  const existing = await query<{ d: string }>(
    `SELECT DISTINCT substr(starts_at, 1, 10) AS d FROM ai_classes
      WHERE starts_at > datetime('now') AND status = 'scheduled'`,
  );
  const have = new Set(existing.map((r) => r.d));

  let created = 0;
  const bank = [...LESSON_BANK];
  for (let day = 0; day < 8 && created < 3; day++) {
    const date = new Date(Date.now() + day * 86_400_000);
    const dayKey = date.toISOString().slice(0, 10);
    if (have.has(dayKey)) continue;

    // Skip the slot if it is already in the past today.
    const startsAt = new Date(`${dayKey}T${String(CLASS_HOUR_UTC).padStart(2, "0")}:00:00.000Z`);
    if (startsAt.getTime() < Date.now() + 30 * 60_000) continue;

    // One flaky generation must never abort the other days.
    try {
      // Rotate subjects deterministically: fewest classes booked so far,
      // then least-recently scheduled, then bank order. A bad rotation here
      // books a week of one subject — exactly what happened with v1.
      const counts = await query<{ subject_name: string; n: number; latest: string }>(
        `SELECT subject_name, COUNT(*) AS n, MAX(starts_at) AS latest FROM ai_classes GROUP BY subject_name`,
      );
      const stat = new Map(counts.map((r) => [r.subject_name, r]));
      const subject = [...bank]
        .map((b, i) => ({ b, i, n: stat.get(b.subjectName)?.n ?? 0, latest: stat.get(b.subjectName)?.latest ?? "" }))
        .sort(
          (x, y) =>
            x.n - y.n ||
            (x.latest < y.latest ? -1 : x.latest > y.latest ? 1 : 0) ||
            x.i - y.i,
        )[0].b;
      const topic = subject.topics[Math.floor(Math.random() * subject.topics.length)];

      const script = await generateLessonScript(subject.subjectName, topic);
      const { id: subjectId } = await resolveSubject(subject.subjectName);
      const roomId = await createClassRoom(subjectId, subject.subjectName, script.topic);

      await execute(
        `INSERT INTO ai_classes (id, room_id, subject_id, subject_name, topic, teacher_name, starts_at, duration_minutes, status, script)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'scheduled', ?9)`,
        [
          crypto.randomUUID(),
          roomId,
          subjectId,
          subject.subjectName,
          script.topic,
          script.teacherName,
          startsAt.toISOString().slice(0, 19).replace("T", " "),
          Math.max(10, Math.round(script.segments.length * 1)),
          JSON.stringify(script),
        ],
      );
      created += 1;
    } catch {
      /* try the next day — the schedule stays topped up over passes */
    }
  }
  return created;
}

/** In-app notification + phone push for classes starting soon. */
async function notifyUpcomingClasses(): Promise<{ notified: number; pushed: number }> {
  const soon = await query<{
    id: string;
    room_id: string;
    subject_id: string | null;
    subject_name: string;
    topic: string;
    teacher_name: string;
  }>(
    `SELECT id, room_id, subject_id, subject_name, topic, teacher_name FROM ai_classes
      WHERE status = 'scheduled' AND notified = 0
        AND starts_at BETWEEN datetime('now') AND datetime('now', '+${NOTIFY_LEAD_MINUTES} minutes')`,
  );
  let notified = 0;
  let pushed = 0;
  for (const c of soon) {
    // Students who chose this subject at registration get the message.
    const students = c.subject_id
      ? await query<{ user_id: string }>(
          `SELECT user_id FROM profiles WHERE onboarded = 1 AND subjects LIKE ?1 LIMIT 500`,
          [`%${c.subject_id}%`],
        )
      : [];
    for (const s of students) {
      const title = `${c.teacher_name}'s ${c.subject_name} class starts soon`;
      const body = `Live AI class on ${c.topic} — tap to join and listen.`;
      await execute(
        `INSERT INTO notifications (user_id, type, title, body, href, data)
         VALUES (?1, 'ai_class', ?2, ?3, ?4, ?5)`,
        [s.user_id, title, body, `/rooms/${c.room_id}`, JSON.stringify({ classId: c.id })],
      ).catch(() => undefined);
      notified += 1;
      if (await notifyPush(s.user_id, { title, body, url: `/rooms/${c.room_id}`, tag: `class-${c.id}` })) {
        pushed += 1;
      }
    }
    await execute(`UPDATE ai_classes SET notified = 1 WHERE id = ?1`, [c.id]);
  }
  return { notified, pushed };
}

/** Hand due classes to the Durable Object teacher engine. */
async function startDueClasses(): Promise<number> {
  const due = await query<{ id: string; room_id: string; teacher_name: string; subject_name: string; topic: string; script: string }>(
    `SELECT id, room_id, teacher_name, subject_name, topic, script FROM ai_classes
      WHERE status = 'scheduled' AND starts_at <= datetime('now', '+2 minutes')`,
  );
  let started = 0;
  for (const c of due) {
    if (await startClass(c.id)) started += 1;
  }
  return started;
}

/**
 * Redistribute the future schedule across subjects (admin action):
 * deletes every future scheduled class together with its room, then rebooks
 * the week with the rotation above. Rooms of classes that already RAN are
 * kept — their boards hold the lesson that was taught.
 */
export async function rebookScheduledClasses(): Promise<{ removed: number; created: number }> {
  const rows = await query<{ id: string; room_id: string }>(
    `SELECT id, room_id FROM ai_classes WHERE status = 'scheduled' ORDER BY starts_at`,
  );
  for (const c of rows) {
    await execute(`DELETE FROM ai_classes WHERE id = ?1`, [c.id]);
    try {
      await execute(`DELETE FROM room_participants WHERE room_id = ?1`, [c.room_id]);
      await execute(`DELETE FROM room_messages WHERE room_id = ?1`, [c.room_id]);
      await execute(
        `DELETE FROM whiteboard_events WHERE doc_id IN (SELECT id FROM whiteboard_documents WHERE room_id = ?1)`,
        [c.room_id],
      );
      await execute(`DELETE FROM whiteboard_documents WHERE room_id = ?1`, [c.room_id]);
      await execute(`DELETE FROM study_rooms WHERE id = ?1`, [c.room_id]);
    } catch {
      /* class row is gone; room cleanup is best-effort */
    }
  }
  let created = 0;
  // ensureUpcomingClasses books at most 3 per pass — loop until the week is full.
  for (let i = 0; i < 5; i++) {
    const n = await ensureUpcomingClasses();
    created += n;
    if (n === 0) break;
  }
  return { removed: rows.length, created };
}

/** Push one class's script into the DO. Returns true when started. */
export async function startClass(classId: string): Promise<boolean> {
  const c = await queryOne<{
    id: string;
    room_id: string;
    teacher_name: string;
    subject_name: string;
    topic: string;
    script: string;
    status: string;
  }>(`SELECT id, room_id, teacher_name, subject_name, topic, script, status FROM ai_classes WHERE id = ?1`, [classId]);
  if (!c || c.status === "live" || c.status === "ended") return false;

  let segments: unknown[] = [];
  try {
    segments = (JSON.parse(c.script) as { segments?: unknown[] }).segments ?? [];
  } catch {
    segments = [];
  }
  if (!segments.length) {
    // Script missing or unusable — write it fresh now rather than lose the class.
    try {
      const script = await generateLessonScript(c.subject_name, c.topic);
      if (script.segments.length) {
        segments = script.segments;
        await execute(`UPDATE ai_classes SET script = ?2 WHERE id = ?1`, [c.id, JSON.stringify(script)]);
      }
    } catch {
      return false;
    }
  }
  if (!segments.length) return false;

  const sent = await callRealtimeClassStart({
    classId: c.id,
    roomId: c.room_id,
    teacherName: c.teacher_name,
    aiUserId: AI_TEACHER_USER_ID,
    subjectName: c.subject_name,
    topic: c.topic,
    segments,
  });
  if (!sent) return false;

  await execute(`UPDATE ai_classes SET status = 'live', notified = 1 WHERE id = ?1`, [c.id]);
  return true;
}

/* --------------------------------------------------------------- DO bridge */

interface DoNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

async function realtimeNs(): Promise<{ ns: DoNamespace | undefined; token: string }> {
  // Worker-scope (cron) env is bound via db.bindRuntimeEnv → getBoundEnv;
  // API-route scope resolves it via getCloudflareContext.
  const bound = getBoundEnv();
  const scope = bound?.REALTIME as DoNamespace | undefined;
  const token = typeof bound?.SF_INTERNAL_TOKEN === "string" ? (bound.SF_INTERNAL_TOKEN as string).trim() : "";
  if (scope && token) return { ns: scope, token };
  try {
    const mod = (await import("@opennextjs/cloudflare")) as unknown as {
      getCloudflareContext?: () => { env?: Record<string, unknown> } | undefined;
    };
    const ctxEnv = mod.getCloudflareContext?.()?.env;
    const ns = ctxEnv?.REALTIME as DoNamespace | undefined;
    const t = typeof ctxEnv?.SF_INTERNAL_TOKEN === "string" ? (ctxEnv.SF_INTERNAL_TOKEN as string).trim() : "";
    if (ns && t) return { ns, token: t };
  } catch {
    /* local dev */
  }
  return { ns: undefined, token: "" };
}

async function callRealtimeClassStart(payload: Record<string, unknown>): Promise<boolean> {
  const { ns, token } = await realtimeNs();
  if (!ns || !token) {
    console.error("[class-scheduler] REALTIME binding/SF_INTERNAL_TOKEN missing — cannot start class");
    return false;
  }
  try {
    const stub = ns.get(ns.idFromName("global"));
    const res = await stub.fetch(
      new Request("https://realtime/internal/class/start", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sf-internal": token },
        body: JSON.stringify(payload),
      }),
    );
    return res.ok;
  } catch (err) {
    console.error("[class-scheduler] class start failed:", err);
    return false;
  }
}

/**
 * Answer a student's question during a LIVE class — the reply is broadcast
 * by the DO as a teacher segment, so everyone HEARS the answer.
 */
export async function answerInLiveClass(roomId: string, question: string): Promise<void> {
  const c = await queryOne<{ id: string; teacher_name: string; subject_name: string; topic: string; script: string }>(
    `SELECT id, teacher_name, subject_name, topic, script FROM ai_classes WHERE room_id = ?1 AND status = 'live'`,
    [roomId],
  );
  if (!c) return;

  let facts = "";
  try {
    const script = JSON.parse(c.script) as { segments?: { heading: string; speech: string }[] };
    facts = (script.segments ?? []).map((s) => `${s.heading}: ${s.speech.slice(0, 800)}`).join("\n---\n");
  } catch {
    /* teach from the topic alone */
  }

  const system = [
    `You are ${c.teacher_name}, a Nigerian secondary-school teacher teaching a LIVE StudyForge class on ${c.subject_name} — topic: ${c.topic}.`,
    "A student asked a question. Answer it for the whole class to HEAR: at most 5 short sentences, Nigerian English, plain spoken text, no markdown.",
    "Easy calculations with clean numbers (g = 10 m/s2), textbook notation only.",
    facts ? `Verified lesson content you may draw from:\n${facts}` : "Teach from standard Nigerian senior-secondary syllabus knowledge.",
    "If the question is off-topic, gently steer the class back on track.",
  ].join("\n");

  const { chat } = await import("@/lib/ai");
  let answer = "";
  try {
    const res = await chat({
      messages: [
        { role: "system", content: system },
        { role: "user", content: question.slice(0, 800) },
      ],
      purpose: "tutor",
      temperature: 0.3,
      maxTokens: 400,
    });
    answer = res.content.replace(/[*_#`]/g, "").replace(/\s{2,}/g, " ").trim().slice(0, 1200);
  } catch {
    return;
  }
  if (!answer) return;

  const { ns, token } = await realtimeNs();
  if (!ns || !token) return;
  try {
    const stub = ns.get(ns.idFromName("global"));
    await stub.fetch(
      new Request("https://realtime/internal/broadcast", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sf-internal": token },
        body: JSON.stringify({
          room: roomId,
          server: {
            t: "teacher_segment",
            room: roomId,
            classId: c.id,
            teacherName: c.teacher_name,
            position: 0,
            heading: "A student asked",
            speech: answer,
            durationMs: Math.max(12_000, Math.round((answer.length / 15) * 1000)),
          },
        }),
      }),
    );
  } catch {
    /* best effort */
  }
}
