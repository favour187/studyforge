import { handler, ok, HttpError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { query } from "@/lib/db";

export const runtime = "nodejs";

/**
 * GET /api/insights — the raw material for the dashboard coach.
 *
 * Everything here is derived from the student's own answered questions; no
 * generated advice is stored. `ai_insights` rows written at submit time are
 * used as a fallback for topics that have too little history to rank live.
 */
export const GET = handler(async () => {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in required.", "unauthenticated");

  const [subjects, topics, trend, stored] = await Promise.all([
    query<{
      subject_id: string;
      subject_name: string;
      total: number;
      correct: number;
      percent: number;
    }>(
      `SELECT s.id AS subject_id, s.name AS subject_name,
              count(*) AS total, sum(qa.is_correct) AS correct,
              ROUND(100.0 * sum(qa.is_correct) / count(*), 1) AS percent
         FROM question_attempts qa
         JOIN subjects s ON s.id = qa.subject_id
        WHERE qa.user_id = ?1
        GROUP BY s.id
       HAVING count(*) >= 3
        ORDER BY percent ASC, total DESC
        LIMIT 6`,
      [user.id],
    ),
    query<{
      topic_id: string;
      topic_name: string;
      subject_name: string;
      total: number;
      correct: number;
      percent: number;
    }>(
      `SELECT t.id AS topic_id, t.name AS topic_name, s.name AS subject_name,
              count(*) AS total, sum(qa.is_correct) AS correct,
              ROUND(100.0 * sum(qa.is_correct) / count(*), 1) AS percent
         FROM question_attempts qa
         JOIN topics t ON t.id = qa.topic_id
         JOIN subjects s ON s.id = qa.subject_id
        WHERE qa.user_id = ?1
        GROUP BY t.id
       HAVING count(*) >= 3
        ORDER BY percent ASC, total DESC
        LIMIT 6`,
      [user.id],
    ),
    query<{ score_percent: number | null; submitted_at: Date }>(
      `SELECT score_percent, submitted_at
         FROM exam_attempts
        WHERE user_id = ?1 AND status = 'submitted' AND score_percent IS NOT NULL
        ORDER BY submitted_at DESC
        LIMIT 12`,
      [user.id],
    ),
    query<{ payload: string; created_at: Date }>(
      `SELECT payload, created_at FROM ai_insights
        WHERE user_id = ?1 AND dismissed_at IS NULL AND kind = 'weak_topic'
        ORDER BY created_at DESC LIMIT 5`,
      [user.id],
    ),
  ]);

  // Live rankings win; stored insights fill gaps so a thin history still
  // gives the coach something honest to point at.
  const fallbackTopics = stored
    .map((r) => {
      try {
        const p = JSON.parse(r.payload) as {
          topicName?: string;
          subjectName?: string;
          percent?: number;
          total?: number;
        };
        return p.topicName
          ? {
              topic_id: null as string | null,
              topic_name: p.topicName,
              subject_name: p.subjectName ?? "",
              total: p.total ?? 0,
              correct: 0,
              percent: typeof p.percent === "number" ? Math.round(p.percent) : 0,
            }
          : null;
      } catch {
        return null;
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .filter((t) => !topics.some((live) => live.topic_name === t.topic_name))
    .slice(0, 3);

  const history = trend.slice().reverse();
  const overall =
    history.length > 0
      ? Math.round(history.reduce((sum, h) => sum + (h.score_percent ?? 0), 0) / history.length)
      : null;
  const previous =
    history.length >= 6
      ? Math.round(
          history.slice(0, Math.floor(history.length / 2)).reduce((s, h) => s + (h.score_percent ?? 0), 0) /
            Math.floor(history.length / 2),
        )
      : null;
  const recent =
    history.length >= 6
      ? Math.round(
          history
            .slice(Math.floor(history.length / 2))
            .reduce((s, h) => s + (h.score_percent ?? 0), 0) /
            (history.length - Math.floor(history.length / 2)),
        )
      : null;

  return ok({
    weakSubjects: subjects,
    weakTopics: [...topics, ...fallbackTopics],
    trend: history.map((h) => ({ score: h.score_percent, at: h.submitted_at })),
    overall,
    delta: previous !== null && recent !== null ? recent - previous : null,
    answered: await query<{ c: number }>(
      `SELECT count(*) AS c FROM question_attempts WHERE user_id = ?1`,
      [user.id],
    ).then((r) => r[0]?.c ?? 0),
  });
});
