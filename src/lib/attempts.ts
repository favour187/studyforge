/**
 * CBT attempt engine: build a question set, record answers, mark, analyse.
 */
import { query, queryOne, withTransaction } from "./db";
import { HttpError } from "./api";
import { clamp } from "./utils";

export type AttemptStatus = "in_progress" | "submitted" | "abandoned";

export type AttemptRow = {
  id: string;
  user_id: string;
  exam_id: string;
  mode: string;
  status: AttemptStatus;
  settings: {
    questionIds?: string[];
    subjects?: string[];
    count?: number;
    shuffle?: boolean;
    title?: string;
  };
  total_questions: number;
  answered_count: number;
  correct_count: number;
  incorrect_count: number;
  skipped_count: number;
  score_percent: number | null;
  started_at: Date;
  submitted_at: Date | null;
  deadline_at: Date | null;
  time_used_seconds: number | null;
};

export type QuestionOptionDto = { id: string; label: string; text: string };
export type QuestionDto = {
  id: string;
  stem: string;
  type: string;
  difficulty: string;
  topicId: string | null;
  topicName: string | null;
  subjectId: string;
  subjectName: string;
  options: QuestionOptionDto[];
  explanation?: string | null;
  hint?: string | null;
  year?: number | null;
  source?: string | null;
};

/** Deterministic PRNG (mulberry32) so a resumed attempt keeps its order. */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(arr: T[], seed: number): T[] {
  const rand = mulberry(seed);
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Select the question set for a new attempt. */
/**
 * Build a paper.
 *
 * Two things matter to a student revising from past questions:
 *
 *  1. **Repeated questions first.** A stem that has already come back in more
 *     than one sitting is the highest-yield thing to meet, so within a year
 *     the order is `repetition_count` descending.
 *  2. **Spread across sittings.** The old implementation ordered by
 *     `created_at`, which meant every paper was the same oldest fifty
 *     questions. Here the pool is dealt round-robin across exam years so one
 *     paper covers as many sittings as the count allows.
 *
 * The same wording is never dealt twice into one paper.
 */
async function pickQuestions(
  examId: string,
  subjectIds: string[],
  count: number,
  shuffle: boolean,
): Promise<string[]> {
  const params: unknown[] = [examId];
  let filter = "";
  if (subjectIds.length > 0) {
    params.push(JSON.stringify(subjectIds));
    filter = `AND q.subject_id IN (SELECT value FROM json_each(?${params.length}))`;
  }
  const rows = await query<{ id: string; stem: string; year: number | null; repetition_count: number }>(
    `SELECT q.id, q.stem, q.year, q.repetition_count
       FROM questions q
      WHERE q.exam_id = ?1 AND q.is_active ${filter}
      ORDER BY q.repetition_count DESC, q.year DESC, q.id`,
    params,
  );
  if (rows.length === 0) {
    throw new HttpError(400, "No questions are available for this selection yet.", "no_questions");
  }

  const seed = Date.now() ^ (Math.random() * 0xffffffff);

  // Bucket by sitting year, highest-yield questions first inside each bucket.
  const byYear = new Map<number, typeof rows>();
  for (const r of rows) {
    const y = r.year ?? 0;
    const bucket = byYear.get(y);
    if (bucket) bucket.push(r);
    else byYear.set(y, [r]);
  }
  // Deterministic shuffle: a resumed attempt keeps the same sitting order.
  const years = shuffle ? shuffled([...byYear.keys()], seed) : [...byYear.keys()];

  const picked: string[] = [];
  const seenStems = new Set<string>();
  const cursor = new Map<number, number>();
  let progressed = true;

  // Round-robin: one question per year per pass, so the paper spans sittings
  // instead of draining a single year.
  while (picked.length < count && progressed) {
    progressed = false;
    for (const y of years) {
      if (picked.length >= count) break;
      const bucket = byYear.get(y)!;
      let idx = cursor.get(y) ?? 0;
      while (idx < bucket.length) {
        const r = bucket[idx++];
        const key = r.stem.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 90);
        if (seenStems.has(key)) continue;
        seenStems.add(key);
        picked.push(r.id);
        progressed = true;
        break;
      }
      cursor.set(y, idx);
    }
  }

  // Fallback: if strict year round-robin ran dry (heavy single-year pools),
  // top up from whatever is left rather than returning a short paper.
  if (picked.length < count) {
    for (const r of rows) {
      if (picked.length >= count) break;
      const key = r.stem.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 90);
      if (seenStems.has(key)) continue;
      seenStems.add(key);
      picked.push(r.id);
    }
  }

  return picked;
}



export async function startAttempt(
  userId: string,
  input: {
    examId: string;
    mode: "cbt" | "practice" | "custom" | "mock";
    subjectIds?: string[];
    questionCount?: number;
    shuffle?: boolean;
  },
): Promise<{ attemptId: string; total: number }> {
  const exam = await queryOne<{
    id: string;
    slug: string;
    duration_minutes: number;
    default_question_count: number;
    name: string;
  }>(`SELECT id, slug, duration_minutes, default_question_count, name FROM examinations WHERE id = ?1 AND is_active`, [
    input.examId,
  ]);
  if (!exam) throw new HttpError(404, "Examination not found.", "not_found");

  // A student may only have one live attempt per exam at a time
  const live = await queryOne<{ id: string }>(
    `SELECT id FROM exam_attempts
      WHERE user_id = ?1 AND exam_id = ?2 AND status = 'in_progress'
      ORDER BY started_at DESC LIMIT 1`,
    [userId, exam.id],
  );

  const count = clamp(
    input.questionCount ?? exam.default_question_count,
    5,
    200,
  );
  const questionIds = await pickQuestions(exam.id, input.subjectIds ?? [], count, input.shuffle !== false);

  // Real-paper pacing: the UTME allots 2 hours for 180 questions — 40
  // seconds per question — and other Nigerian objective papers run about a
  // minute each. A 10-question drill therefore gets a short clock, not the
  // full 2-hour countdown. Mock keeps the full paper length; practice gets
  // 1.5× the exam-condition time to learn as you go.
  const perQuestionSec = exam.slug === "jamb" ? 40 : exam.slug === "post-utme" ? 45 : 60;
  const scaledMin = Math.max(5, Math.round((count * perQuestionSec) / 60));
  let duration: number;
  if (input.mode === "mock") {
    duration = exam.duration_minutes;
  } else if (input.mode === "practice") {
    duration = Math.min(
      Math.round(scaledMin * 1.5) + 5,
      Math.max(exam.duration_minutes, scaledMin),
    );
  } else {
    duration = Math.min(scaledMin, exam.duration_minutes);
  }

  if (live) {
    // Replace the stale attempt's question set with the fresh selection
    await query(
      `UPDATE exam_attempts
          SET settings = ?2, total_questions = ?3, started_at = datetime('now'),
              deadline_at = datetime('now', '+' || ?4 || ' minutes'), answered_count = 0
        WHERE id = ?1`,
      [live.id, JSON.stringify({ questionIds, subjects: input.subjectIds ?? [], count, shuffle: input.shuffle !== false, title: exam.name }), questionIds.length, String(duration)],
    );
    await query(`DELETE FROM attempt_answers WHERE attempt_id = ?1`, [live.id]);
    return { attemptId: live.id, total: questionIds.length };
  }

  const row = await queryOne<{ id: string }>(
    `INSERT INTO exam_attempts (user_id, exam_id, mode, settings, total_questions, deadline_at)
     VALUES (?1,?2,?3,?4,?5, datetime('now', '+' || ?6 || ' minutes'))
     RETURNING id`,
    [
      userId,
      exam.id,
      input.mode,
      JSON.stringify({ questionIds, subjects: input.subjectIds ?? [], count, shuffle: input.shuffle !== false, title: exam.name }),
      questionIds.length,
      String(duration),
    ],
  );
  if (!row) throw new HttpError(500, "Could not start the attempt.");
  return { attemptId: row.id, total: questionIds.length };
}

/** Load the questions of an attempt for the CBT UI (without answers). */
export async function loadAttemptQuestions(attempt: AttemptRow): Promise<QuestionDto[]> {
  const ids = attempt.settings.questionIds ?? [];
  if (ids.length === 0) return [];
  const rows = await query<{
    id: string;
    stem: string;
    type: string;
    difficulty: string;
    topic_id: string | null;
    topic_name: string | null;
    subject_id: string;
    subject_name: string;
    year: number | null;
    source: string | null;
    option_id: string;
    label: string;
    text: string;
  }>(
    `SELECT q.id, q.stem, q.type, q.difficulty, q.topic_id, t.name AS topic_name,
            q.subject_id, s.name AS subject_name, q.year, q.source,
            o.id AS option_id, o.label, o.text
       FROM questions q
       JOIN subjects s ON s.id = q.subject_id
       LEFT JOIN topics t ON t.id = q.topic_id
       JOIN question_options o ON o.question_id = q.id
      WHERE q.id IN (SELECT value FROM json_each(?1)) AND q.is_active
      ORDER BY o.position`,
    [JSON.stringify(ids)],
  );

  const byQuestion = new Map<string, QuestionDto>();
  for (const r of rows) {
    let q = byQuestion.get(r.id);
    if (!q) {
      q = {
        id: r.id,
        stem: r.stem,
        type: r.type,
        difficulty: r.difficulty,
        topicId: r.topic_id,
        topicName: r.topic_name,
        subjectId: r.subject_id,
        subjectName: r.subject_name,
        options: [],
        year: r.year,
        source: r.source,
      };
      byQuestion.set(r.id, q);
    }
    q.options.push({ id: r.option_id, label: r.label, text: r.text });
  }

  // Preserve the stored order
  return ids.map((id) => byQuestion.get(id)).filter((q): q is QuestionDto => Boolean(q));
}

/** Record (or update) a single answer while the attempt is live. */
export async function saveAnswer(
  userId: string,
  attemptId: string,
  input: { questionId: string; optionId: string | null; timeSpentMs: number },
): Promise<{ answered: number }> {
  const attempt = await queryOne<AttemptRow>(
    `SELECT * FROM exam_attempts WHERE id = ?1 AND user_id = ?2`,
    [attemptId, userId],
  );
  if (!attempt) throw new HttpError(404, "Attempt not found.", "not_found");
  if (attempt.status !== "in_progress") {
    throw new HttpError(409, "This attempt has already been submitted.", "already_submitted");
  }
  if (attempt.deadline_at && attempt.deadline_at.getTime() < Date.now()) {
    // Time is up — auto-submit rather than silently accepting answers
    await submitAttempt(userId, attemptId, { timedOut: true });
    throw new HttpError(409, "Time expired — your attempt was submitted automatically.", "expired");
  }
  if (!(attempt.settings.questionIds ?? []).includes(input.questionId)) {
    throw new HttpError(400, "That question is not part of this attempt.", "bad_question");
  }

  await query(
    `INSERT INTO attempt_answers (attempt_id, question_id, option_id, time_spent_ms, answered_at)
     VALUES (?1,?2,?3,?4, datetime('now'))
     ON CONFLICT (attempt_id, question_id) DO UPDATE SET
       option_id = EXCLUDED.option_id,
       time_spent_ms = attempt_answers.time_spent_ms + EXCLUDED.time_spent_ms,
       answered_at = datetime('now')`,
    [attemptId, input.questionId, input.optionId, input.timeSpentMs],
  );

  const agg = await queryOne<{ answered: number }>(
    `SELECT count(*) AS answered FROM attempt_answers
      WHERE attempt_id = ?1 AND option_id IS NOT NULL`,
    [attemptId],
  );
  const answered = agg?.answered ?? 0;
  await query(`UPDATE exam_attempts SET answered_count = ?2 WHERE id = ?1`, [attemptId, answered]);
  return { answered };
}

export type SubjectBreakdown = {
  subjectId: string;
  subjectName: string;
  total: number;
  correct: number;
  incorrect: number;
  skipped: number;
  percent: number;
};

export type TopicBreakdown = {
  topicId: string;
  topicName: string;
  subjectName: string;
  total: number;
  correct: number;
  percent: number;
};

export type SubmitResult = {
  attemptId: string;
  score: number;
  total: number;
  percent: number;
  correct: number;
  incorrect: number;
  skipped: number;
  timeUsedSeconds: number;
  bySubject: SubjectBreakdown[];
  byTopic: TopicBreakdown[];
  passed: boolean;
};

/** Mark the attempt, persist results, and write analytics rows. */

/**
 * During a D1 quota outage, attempt answers land in the Neon mirror; the
 * marking/review queries join `attempt_answers` on the primary store, so
 * unsynced mirror answers must be overlaid or the attempt would score 0.
 * No-op once syncback has stamped the rows.
 */
async function coalesceMirrorAnswers(
  attemptId: string,
  rows: Array<{ question_id?: string; option_id: string | null; time_spent_ms: number | null }>,
): Promise<void> {
  try {
    const { neonQuery, failoverWindowActive } = await import("@/lib/failover");
    if (!(await failoverWindowActive())) return;
    const mirror = await neonQuery<{ question_id: string; option_id: string | null; time_spent_ms: number | null }>(
      `SELECT question_id, option_id, time_spent_ms FROM attempt_answers
        WHERE attempt_id = $1 AND neon_synced_at IS NULL`,
      [attemptId],
    );
    if (!mirror.length) return;
    const byQuestion = new Map(mirror.map((m) => [m.question_id, m]));
    for (const r of rows) {
      const key = r.question_id ?? (r as { id?: string }).id;
      const m = key ? byQuestion.get(key) : undefined;
      if (m) {
        r.option_id = m.option_id;
        r.time_spent_ms = m.time_spent_ms;
      }
    }
  } catch {
    /* window probe or mirror read failed — primary-store answers stand */
  }
}

export async function submitAttempt(
  userId: string,
  attemptId: string,
  opts: { timedOut?: boolean } = {},
): Promise<SubmitResult> {
  const attempt = await queryOne<AttemptRow>(
    `SELECT * FROM exam_attempts WHERE id = ?1 AND user_id = ?2`,
    [attemptId, userId],
  );
  if (!attempt) throw new HttpError(404, "Attempt not found.", "not_found");
  if (attempt.status === "submitted") {
    // Idempotent: return the existing result instead of re-marking
    return loadResult(userId, attemptId);
  }

  const ids = attempt.settings.questionIds ?? [];

  const marked = await withTransaction(async (tx) => {
    // Join every question with its chosen option and the correct option
    const { rows: qrows } = await tx.query<{
      question_id: string;
      option_id: string | null;
      correct_option_id: string;
      subject_id: string;
      subject_name: string;
      topic_id: string | null;
      topic_name: string | null;
      points: number;
      time_spent_ms: number | null;
    }>(
      `SELECT q.id AS question_id,
              a.option_id,
              (SELECT o2.id FROM question_options o2 WHERE o2.question_id = q.id AND o2.is_correct LIMIT 1) AS correct_option_id,
              q.subject_id, s.name AS subject_name, q.topic_id, t.name AS topic_name,
              q.points, a.time_spent_ms
         FROM questions q
         JOIN subjects s ON s.id = q.subject_id
         LEFT JOIN topics t ON t.id = q.topic_id
         LEFT JOIN attempt_answers a ON a.question_id = q.id AND a.attempt_id = ?2
        WHERE q.id IN (SELECT value FROM json_each(?1))
        ORDER BY (SELECT CAST(je.key AS INTEGER) FROM json_each(?1) je WHERE je.value = q.id)`,
      [JSON.stringify(ids), attemptId],
    );

    await coalesceMirrorAnswers(attemptId, qrows);

    let correct = 0;
    let incorrect = 0;
    let skipped = 0;
    let timeUsedMs = 0;

    const subjMap = new Map<string, SubjectBreakdown>();
    const topMap = new Map<string, TopicBreakdown & { subjectName2?: string }>();

    for (const r of qrows) {
      const answered = r.option_id !== null;
      const isCorrect = answered && r.option_id === r.correct_option_id;
      if (!answered) skipped++;
      else if (isCorrect) correct++;
      else incorrect++;
      timeUsedMs += r.time_spent_ms ?? 0;

      await tx.query(
        `INSERT INTO attempt_answers (attempt_id, question_id, option_id, is_correct, time_spent_ms, answered_at)
         VALUES (?1,?2,?3,?4,?5, CASE WHEN ?3 IS NULL THEN NULL ELSE datetime('now') END)
         ON CONFLICT (attempt_id, question_id) DO UPDATE SET is_correct = EXCLUDED.is_correct`,
        [attemptId, r.question_id, r.option_id, isCorrect, r.time_spent_ms ?? 0],
      );

      // Analytics history (only meaningful events: answered questions)
      if (answered) {
        await tx.query(
          `INSERT INTO question_attempts
             (user_id, question_id, subject_id, topic_id, attempt_id, selected_option_id, is_correct, context, time_spent_ms)
           VALUES (?1,?2,?3,
                   CASE WHEN ?4 IS NULL OR EXISTS (SELECT 1 FROM topics t WHERE t.id = ?4) THEN ?4 ELSE NULL END,
                   ?5,?6,?7,?8,?9)`,
          [userId, r.question_id, r.subject_id, r.topic_id, attemptId, r.option_id, isCorrect,
           attempt.mode === "cbt" || attempt.mode === "mock" ? "cbt" : "practice",
           r.time_spent_ms ?? 0],
        );
      }

      // Subject rollup
      let sb = subjMap.get(r.subject_id);
      if (!sb) {
        sb = { subjectId: r.subject_id, subjectName: r.subject_name, total: 0, correct: 0, incorrect: 0, skipped: 0, percent: 0 };
        subjMap.set(r.subject_id, sb);
      }
      sb.total++;
      if (isCorrect) sb.correct++;
      else if (answered) sb.incorrect++;
      else sb.skipped++;

      // Topic rollup
      if (r.topic_id) {
        let tb = topMap.get(r.topic_id);
        if (!tb) {
          tb = { topicId: r.topic_id, topicName: r.topic_name ?? "Topic", subjectName: r.subject_name, total: 0, correct: 0, percent: 0 };
          topMap.set(r.topic_id, tb);
        }
        tb.total++;
        if (isCorrect) tb.correct++;
      }
    }

    const total = qrows.length;
    const percent = total > 0 ? Math.round((correct / total) * 10000) / 100 : 0;
    const exam = await tx.query<{ passing_score: number }>(
      `SELECT passing_score FROM examinations WHERE id = ?1`, [attempt.exam_id],
    );
    const passing = exam.rows[0]?.passing_score ?? 50;

    const elapsedSeconds = attempt.deadline_at
      ? Math.min(
          Math.round((Date.now() - attempt.started_at.getTime()) / 1000),
          Math.round((attempt.deadline_at.getTime() - attempt.started_at.getTime()) / 1000),
        )
      : Math.round((Date.now() - attempt.started_at.getTime()) / 1000);

    await tx.query(
      `UPDATE exam_attempts
          SET status = 'submitted', submitted_at = datetime('now'),
              correct_count = ?2, incorrect_count = ?3, skipped_count = ?4,
              answered_count = ?5, total_questions = ?6, score_percent = ?7,
              time_used_seconds = ?8
        WHERE id = ?1`,
      [attemptId, correct, incorrect, skipped, correct + incorrect, total, percent, elapsedSeconds],
    );

    for (const s of subjMap.values()) s.percent = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
    for (const t of topMap.values()) t.percent = t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0;

    // Update streak / activity on the profile
    await tx.query(
      `UPDATE profiles
          SET last_active_on = CURRENT_DATE,
              streak_days = CASE
                WHEN last_active_on = CURRENT_DATE THEN streak_days
                WHEN last_active_on = CURRENT_DATE - 1 THEN streak_days + 1
                ELSE 1
              END
        WHERE user_id = ?1`,
      [userId],
    );

    // Generate an insight when a topic is clearly weak (>=3 questions, <50%)
    for (const t of topMap.values()) {
      if (t.total >= 3 && t.percent < 50) {
        await tx.query(
          `INSERT INTO ai_insights (user_id, kind, subject_id, topic_id, payload)
           SELECT ?1, 'weak_topic', q.subject_id, q.topic_id,
                  json_object('topicName', ?2, 'subjectName', ?3, 'percent', ?4, 'total', ?5)
             FROM questions q WHERE q.topic_id = ?6 LIMIT 1`,
          [userId, t.topicName, t.subjectName, t.percent, t.total, t.topicId],
        );
      }
    }

    return {
      attemptId,
      score: correct,
      total,
      percent,
      correct,
      incorrect,
      skipped,
      timeUsedSeconds: elapsedSeconds,
      bySubject: [...subjMap.values()].sort((a, b) => b.percent - a.percent),
      byTopic: [...topMap.values()].sort((a, b) => a.percent - b.percent),
      passed: percent >= passing,
    };
  });

  return marked;
}

/** Read a submitted attempt's result without re-marking. */
export async function loadResult(userId: string, attemptId: string): Promise<SubmitResult> {
  const attempt = await queryOne<AttemptRow>(
    `SELECT * FROM exam_attempts WHERE id = ?1 AND user_id = ?2`,
    [attemptId, userId],
  );
  if (!attempt) throw new HttpError(404, "Attempt not found.", "not_found");

  const rows = await query<{
    question_id: string;
    is_correct: boolean | null;
    option_id: string | null;
    subject_id: string;
    subject_name: string;
    topic_id: string | null;
    topic_name: string | null;
  }>(
    `SELECT q.id AS question_id, a.is_correct, a.option_id,
            q.subject_id, s.name AS subject_name, q.topic_id, t.name AS topic_name
       FROM questions q
       JOIN subjects s ON s.id = q.subject_id
       LEFT JOIN topics t ON t.id = q.topic_id
       LEFT JOIN attempt_answers a ON a.question_id = q.id AND a.attempt_id = ?2
      WHERE q.id IN (SELECT value FROM json_each(?1))`,
    [JSON.stringify(attempt.settings.questionIds ?? []), attemptId],
  );

  const subjMap = new Map<string, SubjectBreakdown>();
  const topMap = new Map<string, TopicBreakdown>();
  let correct = 0;
  let incorrect = 0;
  let skipped = 0;

  for (const r of rows) {
    const answered = r.option_id !== null;
    const isCorrect = answered && r.is_correct === true;
    if (!answered) skipped++;
    else if (isCorrect) correct++;
    else incorrect++;

    let sb = subjMap.get(r.subject_id);
    if (!sb) {
      sb = { subjectId: r.subject_id, subjectName: r.subject_name, total: 0, correct: 0, incorrect: 0, skipped: 0, percent: 0 };
      subjMap.set(r.subject_id, sb);
    }
    sb.total++;
    if (isCorrect) sb.correct++;
    else if (answered) sb.incorrect++;
    else sb.skipped++;

    if (r.topic_id) {
      let tb = topMap.get(r.topic_id);
      if (!tb) {
        tb = { topicId: r.topic_id, topicName: r.topic_name ?? "Topic", subjectName: r.subject_name, total: 0, correct: 0, percent: 0 };
        topMap.set(r.topic_id, tb);
      }
      tb.total++;
      if (isCorrect) tb.correct++;
    }
  }

  const total = rows.length;
  const percent = attempt.score_percent ?? (total > 0 ? Math.round((correct / total) * 10000) / 100 : 0);
  for (const s of subjMap.values()) s.percent = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
  for (const t of topMap.values()) t.percent = t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0;

  const exam = await queryOne<{ passing_score: number }>(
    `SELECT passing_score FROM examinations WHERE id = ?1`, [attempt.exam_id],
  );

  return {
    attemptId,
    score: correct,
    total,
    percent,
    correct,
    incorrect,
    skipped,
    timeUsedSeconds: attempt.time_used_seconds ?? 0,
    bySubject: [...subjMap.values()].sort((a, b) => b.percent - a.percent),
    byTopic: [...topMap.values()].sort((a, b) => a.percent - b.percent),
    passed: percent >= (exam?.passing_score ?? 50),
  };
}

/** Per-question review (correct answers + explanations) for a submitted attempt. */
export async function loadReview(userId: string, attemptId: string) {
  const attempt = await queryOne<AttemptRow>(
    `SELECT * FROM exam_attempts WHERE id = ?1 AND user_id = ?2`,
    [attemptId, userId],
  );
  if (!attempt) throw new HttpError(404, "Attempt not found.", "not_found");
  if (attempt.status !== "submitted") throw new HttpError(409, "Attempt is not finished yet.", "not_submitted");

  const ids = attempt.settings.questionIds ?? [];
  const rows = await query<{
    id: string;
    stem: string;
    explanation: string | null;
    hint: string | null;
    subject_name: string;
    topic_name: string | null;
    difficulty: string;
    selected_option_id: string | null;
    is_correct: boolean | null;
    option_id: string;
    label: string;
    text: string;
    is_correct_option: boolean;
  }>(
    `SELECT q.id, q.stem, q.explanation, q.hint, s.name AS subject_name, t.name AS topic_name, q.difficulty,
            a.option_id AS selected_option_id, a.is_correct,
            o.id AS option_id, o.label, o.text, o.is_correct AS is_correct_option
       FROM questions q
       JOIN subjects s ON s.id = q.subject_id
       LEFT JOIN topics t ON t.id = q.topic_id
       LEFT JOIN attempt_answers a ON a.question_id = q.id AND a.attempt_id = ?2
       JOIN question_options o ON o.question_id = q.id
      WHERE q.id IN (SELECT value FROM json_each(?1))
      ORDER BY (SELECT CAST(je.key AS INTEGER) FROM json_each(?1) je WHERE je.value = q.id), o.position`,
    [ids, attemptId],
  );

  // Answers written during an outage live in the mirror until syncback —
  // overlay them so the review shows what the student actually picked.
  {
    const picked = rows.map((r) => ({
      question_id: r.id,
      option_id: r.selected_option_id,
      is_correct: r.is_correct,
      time_spent_ms: null as number | null,
    }));
    await coalesceMirrorAnswers(attemptId, picked);
    const byId = new Map(picked.map((p) => [p.question_id, p]));
    for (const r of rows) {
      const p = byId.get(r.id);
      if (p) {
        r.selected_option_id = p.option_id;
        r.is_correct = p.is_correct as boolean | null;
      }
    }
  }

  type ReviewItem = QuestionDto & {
    selectedOptionId: string | null;
    isCorrect: boolean | null;
    correctOptionIds: string[];
  };
  const map = new Map<string, ReviewItem>();
  for (const r of rows) {
    let q = map.get(r.id);
    if (!q) {
      q = {
        id: r.id,
        stem: r.stem,
        type: "mcq",
        difficulty: r.difficulty,
        topicId: null,
        topicName: r.topic_name,
        subjectId: "",
        subjectName: r.subject_name,
        options: [],
        explanation: r.explanation,
        hint: r.hint,
        selectedOptionId: r.selected_option_id,
        isCorrect: r.is_correct,
        correctOptionIds: [],
      };
      map.set(r.id, q);
    }
    q.options.push({ id: r.option_id, label: r.label, text: r.text });
    if (r.is_correct_option) q.correctOptionIds.push(r.option_id);
  }
  return [...map.values()];
}
