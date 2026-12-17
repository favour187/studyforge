/** Academic analytics — every metric maps to a learning decision. */
import { query, queryOne } from "./db";

export type Overview = {
  questionsAnswered: number;
  accuracy: number;
  studyMinutes: number;
  streakDays: number;
  attemptsCount: number;
  avgPercent: number;
  bestPercent: number;
  trend: { day: string; answered: number; correct: number; accuracy: number }[];
};

export async function getOverview(userId: string, days = 30): Promise<Overview> {
  const [totals, trend, attempts, profile] = await Promise.all([
    queryOne<{ answered: number; correct: number }>(
      `SELECT count(*)::int AS answered,
              count(*) FILTER (WHERE is_correct)::int AS correct
         FROM question_attempts
        WHERE user_id = $1 AND created_at >= now() - ($2 || ' days')::interval`,
      [userId, String(days)],
    ),
    query<{ day: string; answered: number; correct: number }>(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
              count(*)::int AS answered,
              count(*) FILTER (WHERE is_correct)::int AS correct
         FROM question_attempts
        WHERE user_id = $1 AND created_at >= now() - ($2 || ' days')::interval
        GROUP BY 1 ORDER BY 1`,
      [userId, String(days)],
    ),
    queryOne<{ attempts: number; avg: number; best: number }>(
      `SELECT count(*)::int AS attempts,
              COALESCE(round(avg(score_percent)), 0)::int AS avg,
              COALESCE(max(score_percent), 0)::int AS best
         FROM exam_attempts
        WHERE user_id = $1 AND status = 'submitted' AND submitted_at >= now() - ($2 || ' days')::interval`,
      [userId, String(days)],
    ),
    queryOne<{ streak_days: number }>(`SELECT streak_days FROM profiles WHERE user_id = $1`, [userId]),
  ]);

  const answered = totals?.answered ?? 0;
  const correct = totals?.correct ?? 0;

  // Fill empty days so charts don't lie about gaps
  const byDay = new Map(trend.map((t) => [t.day, t]));
  const filled: Overview["trend"] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    const row = byDay.get(d);
    filled.push({
      day: d,
      answered: row?.answered ?? 0,
      correct: row?.correct ?? 0,
      accuracy: row && row.answered > 0 ? Math.round((row.correct / row.answered) * 100) : 0,
    });
  }

  const study = await queryOne<{ minutes: number }>(
    `SELECT COALESCE(sum(duration_minutes), 0)::int AS minutes
       FROM study_sessions
      WHERE user_id = $1 AND started_at >= now() - ($2 || ' days')::interval`,
    [userId, String(days)],
  );

  return {
    questionsAnswered: answered,
    accuracy: answered > 0 ? Math.round((correct / answered) * 100) : 0,
    studyMinutes: study?.minutes ?? 0,
    streakDays: profile?.streak_days ?? 0,
    attemptsCount: attempts?.attempts ?? 0,
    avgPercent: attempts?.avg ?? 0,
    bestPercent: attempts?.best ?? 0,
    trend: filled,
  };
}

export type SubjectStat = {
  subjectId: string;
  subjectName: string;
  examName: string;
  colour: string;
  answered: number;
  correct: number;
  accuracy: number;
  lastPractised: Date | null;
};

export async function getSubjectStats(userId: string): Promise<SubjectStat[]> {
  return query<SubjectStat>(
    `SELECT s.id AS subject_id, s.name AS subject_name, e.name AS exam_name, s.colour,
            count(*)::int AS answered,
            count(*) FILTER (WHERE qa.is_correct)::int AS correct,
            round(100.0 * count(*) FILTER (WHERE qa.is_correct) / nullif(count(*), 0))::int AS accuracy,
            max(qa.created_at) AS last_practised
       FROM question_attempts qa
       JOIN subjects s ON s.id = qa.subject_id
       JOIN examinations e ON e.id = s.exam_id
      WHERE qa.user_id = $1
      GROUP BY s.id, s.name, e.name, s.colour
      ORDER BY answered DESC`,
    [userId],
  );
}

export type TopicStat = {
  topicId: string;
  topicName: string;
  subjectName: string;
  answered: number;
  correct: number;
  accuracy: number;
  avgTimeMs: number;
};

export async function getTopicStats(userId: string, limit = 40): Promise<TopicStat[]> {
  return query<TopicStat>(
    `SELECT t.id AS topic_id, t.name AS topic_name, s.name AS subject_name,
            count(*)::int AS answered,
            count(*) FILTER (WHERE qa.is_correct)::int AS correct,
            round(100.0 * count(*) FILTER (WHERE qa.is_correct) / nullif(count(*), 0))::int AS accuracy,
            round(coalesce(avg(qa.time_spent_ms), 0))::int AS avg_time_ms
       FROM question_attempts qa
       JOIN topics t ON t.id = qa.topic_id
       JOIN subjects s ON s.id = qa.subject_id
      WHERE qa.user_id = $1
      GROUP BY t.id, t.name, s.name
      HAVING count(*) >= 3
      ORDER BY accuracy ASC, answered DESC
      LIMIT $2`,
    [userId, String(limit)],
  );
}

export async function getAttemptHistory(userId: string, limit = 30) {
  return query<{
    id: string;
    exam_name: string;
    mode: string;
    score_percent: number;
    correct_count: number;
    total_questions: number;
    submitted_at: Date;
    time_used_seconds: number | null;
  }>(
    `SELECT a.id, e.name AS exam_name, a.mode, a.score_percent, a.correct_count,
            a.total_questions, a.submitted_at, a.time_used_seconds
       FROM exam_attempts a JOIN examinations e ON e.id = a.exam_id
      WHERE a.user_id = $1 AND a.status = 'submitted'
      ORDER BY a.submitted_at DESC LIMIT $2`,
    [userId, String(limit)],
  );
}

/** Personalised "study this next" list built from real performance data. */
export async function getRecommendations(userId: string, limit = 5) {
  const topics = await getTopicStats(userId, 60);
  const strong = topics.filter((t) => t.accuracy >= 80).slice(0, 2);
  const weak = topics.filter((t) => t.accuracy < 60).slice(0, limit);
  const fresh = topics.filter((t) => t.answered < 5).slice(0, 2);

  const recs: {
    kind: "weak" | "strong" | "new";
    title: string;
    body: string;
    subjectName: string;
    topicName: string;
    accuracy: number | null;
  }[] = [];

  for (const t of weak) {
    recs.push({
      kind: "weak",
      title: `Practise ${t.topicName}`,
      body: `You're at ${t.accuracy}% across ${t.answered} questions in ${t.subjectName}. A focused set here moves your score fastest.`,
      subjectName: t.subjectName,
      topicName: t.topicName,
      accuracy: t.accuracy,
    });
  }
  for (const t of strong) {
    recs.push({
      kind: "strong",
      title: `Keep ${t.topicName} sharp`,
      body: `${t.accuracy}% accuracy — maintain it with a quick mixed set so it doesn't slip.`,
      subjectName: t.subjectName,
      topicName: t.topicName,
      accuracy: t.accuracy,
    });
  }
  for (const t of fresh) {
    recs.push({
      kind: "new",
      title: `Cover ${t.topicName}`,
      body: `Only ${t.answered} questions attempted so far. Build coverage before exam day.`,
      subjectName: t.subjectName,
      topicName: t.topicName,
      accuracy: t.accuracy,
    });
  }

  if (recs.length === 0) {
    recs.push({
      kind: "new",
      title: "Take a diagnostic test",
      body: "Run one timed CBT to establish your baseline — everything below is built from it.",
      subjectName: "",
      topicName: "",
      accuracy: null,
    });
  }

  return recs.slice(0, limit);
}

export async function getTodayTasks(userId: string) {
  return query<{
    id: string;
    title: string;
    scheduled_date: string;
    start_time: string | null;
    duration_minutes: number;
    status: string;
    subject_name: string | null;
  }>(
    `SELECT t.id, t.title, to_char(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
            to_char(t.start_time, 'HH24:MI') AS start_time, t.duration_minutes, t.status,
            s.name AS subject_name
       FROM plan_tasks t
       LEFT JOIN subjects s ON s.id = t.subject_id
      WHERE t.user_id = $1 AND t.scheduled_date = CURRENT_DATE AND t.status <> 'done'
      ORDER BY t.start_time NULLS LAST`,
    [userId],
  );
}
