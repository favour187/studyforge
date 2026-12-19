#!/usr/bin/env node
/**
 * Import real past questions from a downloaded `exam-prep-ng` bank.
 *
 * Source: github.com/donne4real/exam-prep-ng — MIT, `public/data/banks/*.json`,
 * every question carrying a `correctOptionId`, a year, and a sourceUrl back to
 * the page it was taken from.
 *
 * Only JAMB / WAEC / NECO are imported; BECE is a junior-secondary exam this
 * product does not serve. Questions must have 4 or 5 real options and a
 * correct option that actually exists in the list.
 *
 *   node scripts/import-examprep.mjs <bank-dir>     # e.g. /tmp/examprep
 *
 * Idempotent: a question already present (same exam, subject, year and
 * normalised stem) is skipped.
 */
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
const DB_FILE = process.env.SQLITE_PATH || join(process.cwd(), "studyforge.db");
const dir = process.argv[2];
if (!dir) {
  console.error("usage: node scripts/import-examprep.mjs <bank-dir>");
  process.exit(1);
}

const Database = require("better-sqlite3");
const db = new Database(DB_FILE);

/** Exams this product serves, and how their names appear in the bank. */
const EXAM_ALIASES = {
  JAMB: "JAMB / UTME",
  WAEC: "WAEC",
  NECO: "NECO",
};

/** JAMB calls it "Use of English"; everyone else calls it "English Language". */
function subjectNameFor(examLabel, subject) {
  const s = String(subject || "").trim();
  if (examLabel === "JAMB" && /^english language$/i.test(s)) return "Use of English";
  return s;
}

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Dedup key: same board, subject, year and wording = the same question. */
const stemKey = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 90);

/** Bank prompts carry LaTeX delimiters; students should see plain maths. */
function cleanText(s) {
  return String(s ?? "")
    .replace(/\\[([]/g, "")
    .replace(/\\[)\]]/g, "")
    .replace(/\\,|\\;|\\!/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const exams = new Map();
for (const r of db.prepare(`SELECT id, name FROM examinations`).all()) exams.set(r.name, r.id);

const subjects = new Map(); // `${examId}|${name}` -> id
for (const r of db.prepare(`SELECT id, exam_id, name FROM subjects`).all())
  subjects.set(`${r.exam_id}|${r.name.toLowerCase()}`, r.id);

const topics = new Map(); // `${subjectId}|${name.toLowerCase()}` -> id
for (const r of db.prepare(`SELECT id, subject_id, name FROM topics`).all())
  topics.set(`${r.subject_id}|${r.name.toLowerCase()}`, r.id);

const seen = new Set();
for (const r of db.prepare(`SELECT exam_id, subject_id, year, stem FROM questions`).all())
  seen.add(`${r.exam_id}|${r.subject_id}|${r.year}|${stemKey(r.stem)}`);

const insQ = db.prepare(
  `INSERT INTO questions
     (id, exam_id, subject_id, topic_id, type, stem, difficulty, explanation, hint,
      source, year, tags, points, is_active, repetition_count, created_at, updated_at)
   VALUES (?, ?, ?, ?, 'mcq', ?, 'medium', ?, NULL, ?, ?, ?, 1, 1, 1,
           datetime('now'), datetime('now'))`,
);
const insO = db.prepare(
  `INSERT INTO question_options (id, question_id, label, text, position, is_correct)
   VALUES (?, ?, ?, ?, ?, ?)`,
);
const insSubject = db.prepare(
  `INSERT INTO subjects (id, exam_id, name, slug, position, created_at)
   VALUES (?, ?, ?, ?, 99, datetime('now'))`,
);
const insTopic = db.prepare(
  `INSERT INTO topics (id, subject_id, slug, name, position, created_at)
   VALUES (?, ?, ?, ?, 99, datetime('now'))`,
);

function ensureSubject(examId, name) {
  const key = `${examId}|${name.toLowerCase()}`;
  if (subjects.has(key)) return subjects.get(key);
  const id = randomUUID();
  insSubject.run(id, examId, name, slug(name));
  subjects.set(key, id);
  console.log(`  + subject ${name}`);
  return id;
}

function ensureTopic(subjectId, name) {
  const key = `${subjectId}|${name.toLowerCase()}`;
  if (topics.has(key)) return topics.get(key);
  const id = randomUUID();
  insTopic.run(id, subjectId, slug(name), name);
  topics.set(key, id);
  return id;
}

const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
let scanned = 0;
let inserted = 0;
let skippedDup = 0;
let skippedShape = 0;
let skippedExam = 0;

const insertMany = db.transaction(() => {
  for (const file of files) {
    let bank;
    try {
      bank = JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch (e) {
      console.warn(`  ! unreadable ${file}: ${e.message}`);
      continue;
    }
    for (const q of bank.questions ?? []) {
      scanned += 1;
      const examLabel = q.exam;
      const examName = EXAM_ALIASES[examLabel];
      if (!examName) {
        skippedExam += 1;
        continue;
      }
      const examId = exams.get(examName);
      if (!examId) {
        skippedExam += 1;
        continue;
      }

      const opts = Array.isArray(q.options) ? q.options : [];
      const correctId = q.correctOptionId;
      const stem = cleanText(q.prompt);
      const year = Number(q.year);
      const valid =
        stem.length >= 8 &&
        Number.isFinite(year) &&
        (opts.length === 4 || opts.length === 5) &&
        typeof correctId === "string" &&
        opts.some((o) => o && o.id === correctId) &&
        opts.every((o) => o && cleanText(o.text).length > 0);
      if (!valid) {
        skippedShape += 1;
        continue;
      }

      const subjName = subjectNameFor(examLabel, q.subject);
      if (!subjName) {
        skippedShape += 1;
        continue;
      }
      const subjectId = ensureSubject(examId, subjName);
      const key = `${examId}|${subjectId}|${year}|${stemKey(stem)}`;
      if (seen.has(key)) {
        skippedDup += 1;
        continue;
      }
      seen.add(key);

      const topicId = q.topic ? ensureTopic(subjectId, cleanText(q.topic)) : null;
      const explanation = q.explanation ? cleanText(q.explanation) : null;
      const qid = randomUUID();
      insQ.run(
        qid,
        examId,
        subjectId,
        topicId,
        stem,
        explanation,
        "exam-prep-ng",
        year,
        q.topic ? JSON.stringify([cleanText(q.topic)]) : "[]",
      );

      const correctIndex = opts.findIndex((o) => o.id === correctId);
      opts.forEach((o, i) => {
        insO.run(randomUUID(), qid, String.fromCharCode(65 + i), cleanText(o.text), i, i === correctIndex ? 1 : 0);
      });
      inserted += 1;
    }
  }
});

console.log(`importing from ${dir} (${files.length} files)…`);
insertMany();

/**
 * How many sittings a stem has appeared in, so repeated questions are dealt
 * first. Grouped across every board: the same wording in two years means it
 * is a recurring question students should see again.
 */
const groups = new Map();
for (const r of db.prepare(`SELECT id, exam_id, stem FROM questions`).all()) {
  const k = `${r.exam_id}|${stemKey(r.stem)}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r.id);
}
const upd = db.prepare(`UPDATE questions SET repetition_count = ? WHERE id = ?`);
const rank = db.transaction(() => {
  for (const ids of groups.values()) {
    const n = ids.length;
    for (const id of ids) upd.run(n, id);
  }
});
rank();

const total = db.prepare(`SELECT count(*) n FROM questions`).get().n;
const byExam = db
  .prepare(
    `SELECT e.name, count(*) n FROM questions q JOIN examinations e ON e.id = q.exam_id
      GROUP BY e.id ORDER BY n DESC`,
  )
  .all();
const years = db
  .prepare(`SELECT min(year) a, max(year) b, sum(CASE WHEN year >= 2017 THEN 1 ELSE 0 END) recent FROM questions`)
  .get();
const recent = db
  .prepare(`SELECT count(*) n FROM questions WHERE year >= 2017 AND is_active = 1`)
  .get().n;

console.log(`\nscanned ${scanned}`);
console.log(`  inserted          ${inserted}`);
console.log(`  skipped duplicate ${skippedDup}`);
console.log(`  skipped shape     ${skippedShape}`);
console.log(`  skipped exam      ${skippedExam} (BECE / unmapped)`);
console.log(`\ntotal questions: ${total}`);
for (const r of byExam) console.log(`  ${r.name.padEnd(14)} ${r.n}`);
console.log(`years ${years.a}–${years.b} · ${recent} in 2017+`);

db.close();
