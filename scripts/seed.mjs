#!/usr/bin/env node
/**
 * Seeds the database with the examination catalogue, question bank,
 * starter communities and (optionally) a demo student.
 *
 * Idempotent: re-running updates in place instead of duplicating.
 * Usage: node scripts/seed.mjs [--demo]
 */
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "./lib/sqlite-client.mjs";
import { EXAMS, TOPICS, QUESTIONS } from "./seed-data.mjs";
import { seedDemoProgress } from "./demo-progress.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    let v = t.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[k] === undefined) process.env[k] = v;
  }
}
loadEnvFile(join(ROOT, ".env.local"));
loadEnvFile(join(ROOT, ".env"));

// scrypt hash matching src/lib/auth.ts format
import { scryptSync, randomBytes } from "node:crypto";
function hashPasswordForSeed(password) {
  const salt = randomBytes(16);
  const N = 16384, r = 8, p = 1, keyLen = 64;
  const derived = scryptSync(password, salt, keyLen, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${derived.toString("base64")}`;
}

const CONNECTION = process.env.DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5433/studyforge";

const COMMUNITIES = [
  { slug: "jamb-aspirants", name: "JAMB Aspirants", kind: "exam", examSlug: "jamb", colour: "#4338CA", description: "Everything UTME — strategies, past questions, cut-off marks and study partners.", posts: [
    { kind: "discussion", title: "How I went from 187 to 264 in one month of CBT practice", body: "My routine: 2 timed CBTs daily (Use of English + one other), then review every wrong answer with the explanation before sleeping. The analytics tab showed my weakest topic was Comprehension — I drilled it for 4 days straight and it stopped bleeding marks. Consistency beats marathon sessions." },
    { kind: "question", title: "Is 200 a realistic cut-off for engineering with these scores?", body: "Mock scores so far: Physics 62%, Chemistry 58%, Mathematics 71%, Use of English 64%. My target course is Mechanical Engineering at a federal university. Should I keep pushing Mathematics higher or balance the others?" },
    { kind: "resource", title: "Free past-question review method that actually sticks", body: "After every practice set, write down only the questions you got wrong or guessed, group them by topic, and redo that group 48 hours later. Spaced repetition without any app — just a notebook and honesty.", resourceUrl: "https://studyforge.xyz/analytics" },
  ] },
  { slug: "waec-prep-squad", name: "WAEC Prep Squad", kind: "exam", examSlug: "waec", colour: "#7C3AED", description: "SS3 students preparing for WAEC — share resources, past papers and encouragement.", posts: [
    { kind: "discussion", title: "Best order to tackle the English paper", body: "I now answer the lexis-and-structure section first while my brain is fresh, then comprehension, then summary. Summary is where most people lose marks — always count your words." },
    { kind: "question", title: "Does WAEC give marks for working in Mathematics?", body: "I've been told method marks exist even when the final answer is wrong. Can anyone confirm how strict marking is for structured questions?" },
  ] },
  { slug: "physics-mastery", name: "Physics Mastery", kind: "subject", subjectSlug: "physics", colour: "#06B6D4", description: "Mechanics to modern physics — break down every hard topic together.", posts: [
    { kind: "discussion", title: "The free-body diagram trick that fixed my statics questions", body: "Draw the diagram before touching any formula. Resolve forces along the direction of possible motion only. It sounds basic but it removes half the errors." },
    { kind: "question", title: "Why does the electric field inside a conductor become zero at equilibrium?", body: "I understand the math but not the intuition. If charges are free to move, why do they stop exactly when the internal field vanishes?" },
  ] },
  { slug: "mathematics-lab", name: "Mathematics Lab", kind: "subject", subjectSlug: "mathematics", colour: "#4F46E5", description: "Algebra to calculus — post your toughest problems and solve them together.", posts: [
    { kind: "discussion", title: "My quadratic equations checklist", body: "1) Try factorising first. 2) If the coefficients are ugly, check the discriminant. 3) Complete the square only when the question asks for it. 4) Always verify both roots back in the original equation." },
  ] },
  { slug: "study-partners-hub", name: "Study Partners Hub", kind: "general", colour: "#0E7490", description: "Find a study partner, join a room, and keep each other accountable.", posts: [
    { kind: "discussion", title: "Drop your exam track and preferred study time", body: "Post your exam, your usual study window and the subject you hate most. Reply to someone whose schedule matches yours and start a room together." },
    { kind: "question", title: "How do you stay focused when studying alone at night?", body: "My concentration collapses after 9pm. I end up checking my phone every five minutes. What routines actually work for you?" },
  ] },
];

async function main() {
  const client = new pg.Client({ connectionString: CONNECTION });
  await client.connect();
  const withDemo = process.argv.includes("--demo");
  let counts = { exams: 0, subjects: 0, topics: 0, questions: 0, options: 0, communities: 0, posts: 0, users: 0 };

  try {
    await client.query("BEGIN");

    // ---------------------------------------------------------- examinations
    for (const [i, e] of EXAMS.entries()) {
      const r = await client.query(
        `INSERT INTO examinations (slug, name, board, description, duration_minutes, default_question_count, passing_score, colour, position)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (slug) DO UPDATE SET
           name = EXCLUDED.name, board = EXCLUDED.board, description = EXCLUDED.description,
           duration_minutes = EXCLUDED.duration_minutes, default_question_count = EXCLUDED.default_question_count,
           passing_score = EXCLUDED.passing_score, colour = EXCLUDED.colour, position = EXCLUDED.position
         RETURNING id`,
        [e.slug, e.name, e.board, e.description, e.duration, e.defaultCount, e.passing, e.colour, i],
      );
      const examId = r.rows[0].id;
      counts.exams++;

      // ---------------------------------------------------------- subjects
      for (const [si, s] of e.subjects.entries()) {
        const sr = await client.query(
          `INSERT INTO subjects (exam_id, slug, name, code, colour, position, is_compulsory)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (exam_id, slug) DO UPDATE SET
             name = EXCLUDED.name, code = EXCLUDED.code, colour = EXCLUDED.colour,
             position = EXCLUDED.position, is_compulsory = EXCLUDED.is_compulsory
           RETURNING id`,
          [examId, s.slug, s.name, s.code, e.colour, si, Boolean(s.compulsory)],
        );
        const subjectId = sr.rows[0].id;
        counts.subjects++;

        // ---------------------------------------------------------- topics
        const topics = TOPICS[s.slug] || ["General"];
        for (const [ti, tname] of topics.entries()) {
          const tslug = tname.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          await client.query(
            `INSERT INTO topics (subject_id, slug, name, position)
             VALUES ($1,$2,$3,$4)
             ON CONFLICT (subject_id, slug) DO UPDATE SET name = EXCLUDED.name, position = EXCLUDED.position`,
            [subjectId, tslug, tname, ti],
          );
          counts.topics++;
        }
      }
    }

    // ---------------------------------------------------------- questions
    const examIdBySlug = new Map(
      (await client.query(`SELECT id, slug FROM examinations`)).rows.map((r) => [r.slug, r.id]),
    );
    const subjRows = (await client.query(`SELECT id, exam_id, slug FROM subjects`)).rows;
    const subjByKey = new Map(subjRows.map((r) => [`${r.exam_id}:${r.slug}`, r.id]));

    // Topic lookup per subject
    const topicRows = (await client.query(`SELECT id, subject_id, slug, name FROM topics`)).rows;
    const topicByName = new Map(topicRows.map((r) => [`${r.subject_id}:${r.name.toLowerCase()}`, r.id]));

    // Which exam does a question belong to? Match the source field first, else the
    // exam whose subject list contains that subject and that has the fewest questions.
    const questionExam = (item) => {
      const src = (item.source || "").toUpperCase();
      const bySource = EXAMS.find((e) => e.board === src);
      if (bySource) return bySource.slug;
      // default: prefer jamb-style exams that include this subject
      const candidates = EXAMS.filter((e) => e.subjects.some((s) => s.slug === item.subject));
      return candidates[0]?.slug;
    };

    for (const item of QUESTIONS) {
      const examSlug = questionExam(item);
      const examId = examIdBySlug.get(examSlug);
      if (!examId) continue;
      const subjectId = subjByKey.get(`${examId}:${item.subject}`);
      if (!subjectId) continue;
      const topicId = topicByName.get(`${subjectId}:${item.topic.toLowerCase()}`) ?? null;

      const existing = await client.query(
        `SELECT id FROM questions WHERE stem = $1 AND subject_id = $2`,
        [item.stem, subjectId],
      );

      let questionId;
      if (existing.rows.length > 0) {
        questionId = existing.rows[0].id;
        await client.query(
          `UPDATE questions SET topic_id = $2, difficulty = $3, explanation = $4, source = $5, year = $6, is_active = true WHERE id = $1`,
          [questionId, topicId, item.difficulty, item.explanation, item.source ?? null, item.year ?? null],
        );
        await client.query(`DELETE FROM question_options WHERE question_id = $1`, [questionId]);
      } else {
        const qr = await client.query(
          `INSERT INTO questions (exam_id, subject_id, topic_id, stem, difficulty, explanation, source, year, tags)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [examId, subjectId, topicId, item.stem, item.difficulty, item.explanation,
           item.source ?? null, item.year ?? null, item.tags ?? []],
        );
        questionId = qr.rows[0].id;
        counts.questions++;
      }

      const labels = ["A", "B", "C", "D"];
      for (let oi = 0; oi < item.options.length; oi++) {
        await client.query(
          `INSERT INTO question_options (question_id, label, text, is_correct, position)
           VALUES ($1,$2,$3,$4,$5)`,
          [questionId, labels[oi], item.options[oi], oi === item.correct, oi],
        );
        counts.options++;
      }
    }

    // ---------------------------------------------------------- communities
    for (const c of COMMUNITIES) {
      const examId = c.examSlug ? examIdBySlug.get(c.examSlug) ?? null : null;
      let subjectId = null;
      if (c.subjectSlug) {
        const row = (await client.query(
          `SELECT s.id FROM subjects s JOIN examinations e ON e.id = s.exam_id
            WHERE s.slug = $1 ORDER BY e.position LIMIT 1`, [c.subjectSlug],
        )).rows[0];
        subjectId = row?.id ?? null;
      }
      const cr = await client.query(
        `INSERT INTO communities (slug, name, description, kind, exam_id, subject_id, colour)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (slug) DO UPDATE SET
           name = EXCLUDED.name, description = EXCLUDED.description, kind = EXCLUDED.kind,
           exam_id = EXCLUDED.exam_id, subject_id = EXCLUDED.subject_id, colour = EXCLUDED.colour
         RETURNING id`,
        [c.slug, c.name, c.description, c.kind, examId, subjectId, c.colour],
      );
      const communityId = cr.rows[0].id;
      counts.communities++;

      for (const p of c.posts ?? []) {
        const exists = await client.query(
          `SELECT id FROM community_posts WHERE community_id = $1 AND title = $2`,
          [communityId, p.title],
        );
        if (exists.rows.length === 0) {
          await client.query(
            `INSERT INTO community_posts (community_id, kind, title, body, resource_url)
             VALUES ($1,$2,$3,$4,$5)`,
            [communityId, p.kind, p.title, p.body, p.resourceUrl ?? null],
          );
          counts.posts++;
          await client.query(
            `UPDATE communities SET post_count = post_count + 1 WHERE id = $1`, [communityId],
          );
        }
      }
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Seed failed:", err.message);
    await client.end();
    process.exit(1);
  }

  // ---------------------------------------------------------- demo student
  if (withDemo) {
    const email = "demo@studyforge.xyz";
    const existing = await client.query(`SELECT id FROM users WHERE lower(email) = $1`, [email]);
    if (existing.rows.length === 0) {
      const hash = hashPasswordForSeed("StudyDemo123");
      const ur = await client.query(
        `INSERT INTO users (email, password_hash, email_verified) VALUES ($1,$2,true) RETURNING id`,
        [email, hash],
      );
      const userId = ur.rows[0].id;
      await client.query(
        `INSERT INTO profiles (user_id, display_name, exam_track, academic_level, onboarded, goals, subjects)
         VALUES ($1,'Demo Student','JAMB','SS3',true,$2::jsonb,$3::jsonb)`,
        [userId, JSON.stringify(["Score 250+ in JAMB", "Master Physics and Mathematics"]),
         JSON.stringify([])],
      );
      counts.users++;
      console.log(`✔ Demo student: ${email} / StudyDemo123`);
    } else {
      console.log("• Demo student already exists");
    }

    // Attempt history, focus sessions, bookmarks, notifications and a weekly
    // plan so analytics/dashboard/planner are populated for the demo account.
    const progress = await seedDemoProgress(client);
    if (progress) {
      counts.attempts = progress.attempts;
      counts.progress = progress;
      console.log(
        `✔ Demo progress: ${progress.attempts} attempts · ${progress.answers} answers · ` +
          `${progress.sessions} focus sessions · ${progress.bookmarks} bookmarks · ` +
          `${progress.notifications} notifications · ${progress.tasks} plan tasks · ` +
          `${progress.memberships} community joins`,
      );
    } else {
      console.log("• Demo progress already seeded");
    }
  }

  await client.end();
  console.log(`Seeded: ${counts.exams} exams · ${counts.subjects} subjects · ${counts.topics} topics · ${counts.questions} new questions (${counts.options} options) · ${counts.communities} communities · ${counts.posts} posts${counts.users ? ` · ${counts.users} demo user` : ""}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
