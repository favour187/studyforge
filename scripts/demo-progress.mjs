/**
 * Demo-student progress: attempts, answers, focus sessions, bookmarks,
 * notifications, an active study plan and community memberships.
 *
 * Clearly labelled seed data for `demo@studyforge.xyz` only. It never touches
 * real user accounts, and it is idempotent — if the demo student already has
 * attempts, this is a no-op.
 *
 * Called by `node scripts/seed.mjs --demo`.
 */

function pick(arr, n, offset = 0) {
  const out = [];
  for (let i = 0; i < n && i < arr.length; i++) out.push(arr[(offset + i) % arr.length]);
  return out;
}

function daysAgo(d, hour = 17, minute = 0) {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(hour, minute, 0, 0);
  return t;
}

export async function seedDemoProgress(client) {
  const users = await client.query(`SELECT id FROM users WHERE lower(email) = $1`, ["demo@studyforge.xyz"]);
  if (users.rows.length === 0) return null;
  const userId = users.rows[0].id;

  const existing = await client.query(`SELECT 1 FROM exam_attempts WHERE user_id = $1 LIMIT 1`, [userId]);
  if (existing.rows.length > 0) return null; // already seeded

  const counts = { attempts: 0, answers: 0, sessions: 0, bookmarks: 0, notifications: 0, tasks: 0, memberships: 0 };

  // ---------------------------------------------------------- question pool
  const optRes = await client.query(
    `SELECT q.id AS question_id, q.subject_id, q.topic_id, s.slug AS subject_slug,
            o.id AS option_id, o.is_correct
       FROM questions q
       JOIN subjects s ON s.id = q.subject_id
       JOIN question_options o ON o.question_id = q.id
      WHERE q.is_active
      ORDER BY q.id, o.position`,
  );

  const byQuestion = new Map();
  for (const row of optRes.rows) {
    if (!byQuestion.has(row.question_id)) {
      byQuestion.set(row.question_id, {
        id: row.question_id,
        subjectId: row.subject_id,
        topicId: row.topic_id,
        subjectSlug: row.subject_slug,
        options: [],
        correctId: null,
      });
    }
    const q = byQuestion.get(row.question_id);
    q.options.push(row.option_id);
    if (row.is_correct) q.correctId = row.option_id;
  }
  const pool = [...byQuestion.values()].filter((q) => q.correctId && q.options.length >= 2);
  if (pool.length === 0) return null;

  // ------------------------------------------------------------- exams/mode
  const exams = (await client.query(`SELECT id, slug FROM examinations`)).rows;
  const examBySlug = Object.fromEntries(exams.map((e) => [e.slug, e]));
  const primary = examBySlug.jamb ?? exams[0];
  const secondary = examBySlug.waec ?? primary;

  // Group the pool by subject so each attempt stays subject-focused
  const bySubject = {};
  for (const q of pool) (bySubject[q.subjectSlug] ??= []).push(q);
  const subjectSlugs = Object.keys(bySubject);

  // ------------------------------------------------- 7 attempts, rising trend
  const trajectory = [0.42, 0.47, 0.53, 0.58, 0.62, 0.68, 0.74];

  for (let i = 0; i < trajectory.length; i++) {
    const target = trajectory[i];
    const subjectSlug = subjectSlugs[i % subjectSlugs.length];
    const questions = pick(bySubject[subjectSlug] ?? pool, 12, i * 3);
    const exam = i % 3 === 2 ? secondary : primary;
    const startedAt = daysAgo(21 - i * 3, 16 + (i % 5));
    const durationSec = 45 * 60;
    const submittedAt = new Date(startedAt.getTime() + (durationSec - (i % 7) * 60) * 1000);

    // Deterministic spread of right/wrong answers
    const correctTarget = Math.round(questions.length * target);
    const order = questions.map((q, idx) => ({ q, idx })).sort((a, b) => ((a.idx * 7 + i * 3) % 13) - ((b.idx * 7 + i * 3) % 13));

    let correct = 0;
    let incorrect = 0;
    const answers = [];

    for (let k = 0; k < order.length; k++) {
      const q = order[k].q;
      const isRight = k < correctTarget;
      if (isRight) correct++;
      else incorrect++;
      const selectedId = isRight
        ? q.correctId
        : q.options.find((o) => o !== q.correctId) ?? q.correctId;
      answers.push({ q, selectedId, isRight, ms: 18_000 + ((k * 5_000 + i * 1_700) % 42_000) });
    }

    const skipped = 0;
    const score = Math.round((correct / questions.length) * 10000) / 100;

    const attempt = await client.query(
      `INSERT INTO exam_attempts
         (user_id, exam_id, mode, status, settings, total_questions, answered_count,
          correct_count, incorrect_count, skipped_count, score_percent,
          started_at, submitted_at, deadline_at, time_used_seconds)
       VALUES ($1,$2,$3,'submitted',$4,$5,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING id`,
      [
        userId,
        exam.id,
        i % 4 === 3 ? "practice" : "cbt",
        JSON.stringify({ subjects: [subjectSlug], count: questions.length, seeded: true }),
        questions.length,
        correct,
        incorrect,
        skipped,
        score,
        startedAt,
        submittedAt,
        new Date(startedAt.getTime() + durationSec * 1000),
        Math.round((submittedAt - startedAt) / 1000),
      ],
    );
    const attemptId = attempt.rows[0].id;

    for (const a of answers) {
      await client.query(
        `INSERT INTO attempt_answers (attempt_id, question_id, option_id, is_correct, time_spent_ms, answered_at)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [attemptId, a.q.id, a.selectedId, a.isRight, a.ms, submittedAt],
      );
      await client.query(
        `INSERT INTO question_attempts
           (user_id, question_id, subject_id, topic_id, attempt_id, selected_option_id, is_correct, context, time_spent_ms, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'cbt',$8,$9)`,
        [userId, a.q.id, a.q.subjectId, a.q.topicId, attemptId, a.selectedId, a.isRight, a.ms, submittedAt],
      );
      counts.answers++;
    }
    counts.attempts++;
  }

  // ----------------------------------------------------- profile progression
  await client.query(
    `UPDATE profiles
        SET streak_days = 6,
            last_active_on = CURRENT_DATE,
            focus_minutes = 470,
            experience = 640,
            updated_at = now()
      WHERE user_id = $1`,
    [userId],
  );

  // -------------------------------------------------------- focus sessions
  const sessionLabels = [
    { days: 1, minutes: 50, label: "Physics — mechanics drills" },
    { days: 2, minutes: 45, label: "Use of English — comprehension" },
    { days: 4, minutes: 90, label: "Full JAMB mock review" },
    { days: 6, minutes: 35, label: "Mathematics — quadratics" },
  ];
  for (const s of sessionLabels) {
    const start = daysAgo(s.days, 19);
    const end = new Date(start.getTime() + s.minutes * 60_000);
    await client.query(
      `INSERT INTO study_sessions (user_id, started_at, ended_at, duration_minutes, kind, notes)
       VALUES ($1,$2,$3,$4,'focus',$5)`,
      [userId, start, end, s.minutes, s.label],
    );
    counts.sessions++;
  }

  // ------------------------------------------------------------- bookmarks
  const bm = pick(pool, 5, 11);
  for (const q of bm) {
    await client.query(
      `INSERT INTO bookmarks (user_id, question_id, note) VALUES ($1,$2,$3)
         ON CONFLICT DO NOTHING`,
      [userId, q.id, "Got this wrong twice — redo before the exam."],
    );
    counts.bookmarks++;
  }

  // --------------------------------------------------------- notifications
  const notes = [
    {
      type: "welcome",
      title: "Welcome to StudyForge",
      body: "Your JAMB track is set. Start with a 10-question practice run to unlock your analytics.",
      href: "/exams",
      created: daysAgo(21, 9),
      read: daysAgo(20, 10),
    },
    {
      type: "streak",
      title: "6-day study streak",
      body: "One more day and you hit a full week. Finish a focus session today to keep it alive.",
      href: "/planner",
      created: daysAgo(1, 20),
      read: null,
    },
    {
      type: "exam_reminder",
      title: "Mock CBT scheduled for Saturday",
      body: "Your planner has a 120-minute JAMB mock. Start it from the exams page when you're ready.",
      href: "/exams",
      created: daysAgo(2, 8),
      read: daysAgo(2, 21),
    },
    {
      type: "community_reply",
      title: "New reply in JAMB Aspirants",
      body: "Someone replied to the cut-off mark thread you were reading.",
      href: "/communities/jamb-aspirants",
      created: daysAgo(3, 14),
      read: null,
    },
  ];
  for (const n of notes) {
    await client.query(
      `INSERT INTO notifications (user_id, type, title, body, href, created_at, read_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [userId, n.type, n.title, n.body, n.href, n.created, n.read],
    );
    counts.notifications++;
  }

  // -------------------------------------------- active plan + weekly tasks
  const monday = daysAgo((new Date().getDay() + 6) % 7, 8);
  const plan = await client.query(
    `INSERT INTO study_plans (user_id, title, start_date, end_date, goal_minutes, status)
     VALUES ($1,$2,$3,$4,1500,'active')
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [userId, "JAMB sprint — 3 weeks out", monday, new Date(monday.getTime() + 84 * 86_400_000)],
  );

  let planId = plan.rows[0]?.id ?? null;
  if (!planId) {
    // An active plan already exists (e.g. the demo student created one in the UI)
    const existingPlan = await client.query(
      `SELECT id FROM study_plans WHERE user_id = $1 AND status = 'active'
        ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );
    planId = existingPlan.rows[0]?.id ?? null;
  }

  const hasTasks = planId
    ? (await client.query(`SELECT 1 FROM plan_tasks WHERE plan_id = $1 LIMIT 1`, [planId])).rows.length > 0
    : true;

  if (planId && !hasTasks) {
    const tasks = [
      { title: "20 Physics past questions (mechanics)", kind: "practice", day: 0, time: "18:30", minutes: 45, done: true },
      { title: "Read: Comprehension strategies", kind: "read", day: 1, time: "17:00", minutes: 30, done: true },
      { title: "Mathematics — quadratic equations drill", kind: "practice", day: 2, time: "19:00", minutes: 40, done: true },
      { title: "Revise Chemistry: redox reactions", kind: "revise", day: 3, time: "18:00", minutes: 35, done: false },
      { title: "Timed JAMB mock (Use of English)", kind: "mock", day: 4, time: "09:00", minutes: 120, done: false },
      { title: "Review every wrong answer from the mock", kind: "revise", day: 5, time: "16:00", minutes: 60, done: false },
    ];
    for (const t of tasks) {
      const date = new Date(monday.getTime() + t.day * 86_400_000);
      await client.query(
        `INSERT INTO plan_tasks (plan_id, user_id, title, kind, scheduled_date, start_time, duration_minutes, status, completed_at, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          planId,
          userId,
          t.title,
          t.kind,
          date,
          t.time,
          t.minutes,
          t.done ? "done" : "planned",
          t.done ? new Date(date.getTime() + t.minutes * 60_000) : null,
          "Seeded demo task",
        ],
      );
      counts.tasks++;
    }
  }

  // -------------------------------------------------- community membership
  const comms = (
    await client.query(`SELECT id FROM communities WHERE slug IN ('jamb-aspirants','physics-mastery')`)
  ).rows;
  for (const c of comms) {
    const already = await client.query(
      `SELECT 1 FROM community_members WHERE community_id = $1 AND user_id = $2`,
      [c.id, userId],
    );
    if (already.rows.length > 0) continue;
    await client.query(
      `INSERT INTO community_members (community_id, user_id, role) VALUES ($1,$2,'member')`,
      [c.id, userId],
    );
    await client.query(`UPDATE communities SET member_count = member_count + 1 WHERE id = $1`, [c.id]);
    counts.memberships++;
  }

  return counts;
}
