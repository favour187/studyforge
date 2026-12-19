#!/usr/bin/env node
/**
 * Import recent past questions from the Exampadi master bank.
 *
 * Source: github.com/zero7065/Exampadi (MIT) — `src/data/questions/master-bank/*.json`.
 * This is the only free source found that carries **2025 and 2026** papers,
 * which is exactly where this product had nothing.
 *
 * Only rows whose own `source` field says `past` are taken. The bank also
 * ships `seed` and `generated` filler (e.g. "Solve: x + 9 = 20"), which is
 * not a past paper and is dropped rather than passed off as one.
 *
 *   node scripts/import-exampadi.mjs <bank-dir>     # e.g. /tmp/exampadi
 *
 * Idempotent on exam|subject|year|normalised stem.
 */
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
const DB_FILE = process.env.SQLITE_PATH || join(process.cwd(), "studyforge.db");
const dir = process.argv[2];
if (!dir) {
  console.error("usage: node scripts/import-exampadi.mjs <bank-dir>");
  process.exit(1);
}

const Database = require("better-sqlite3");
const db = new Database(DB_FILE);

const EXAM_ALIASES = { JAMB: "JAMB / UTME", WAEC: "WAEC", NECO: "NECO", NABTEB: "NABTEB" };

/**
 * Subject names differ per board and per source. Anything not matched is
 * created under the exam, so a genuinely new subject is never silently lost.
 */
const SUBJECT_ALIASES = [
  [/^use of english language$/i, "Use of English", "JAMB / UTME"],
  [/^use of english language$/i, "English Language", null],
  [/^use of english$/i, "Use of English", "JAMB / UTME"],
  [/^english$/i, "Use of English", "JAMB / UTME"],
  [/^english$/i, "English Language", null],
  [/^christian religious studies$/i, "Christian Religious Knowledge", "JAMB / UTME"],
  [/^financial accounting$/i, "Accounting", null],
  [/^crs$/i, "Christian Religious Knowledge", null],
];

function subjectNameFor(examName, subject) {
  const s = String(subject || "").trim();
  for (const [re, alias, examScope] of SUBJECT_ALIASES) {
    if (re.test(s) && (examScope === null || examScope === examName)) return alias;
  }
  return s;
}

const slug = (s) =>
  s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const stemKey = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 90);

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

const subjects = new Map();
for (const r of db.prepare(`SELECT id, exam_id, name FROM subjects`).all())
  subjects.set(`${r.exam_id}|${r.name.toLowerCase()}`, r.id);

const topics = new Map();
for (const r of db.prepare(`SELECT id, subject_id, name FROM topics`).all())
  topics.set(`${r.subject_id}|${r.name.toLowerCase()}`, r.id);

const seen = new Set();
for (const r of db.prepare(`SELECT exam_id, subject_id, year, stem FROM questions`).all())
  seen.add(`${r.exam_id}|${r.subject_id}|${r.year}|${stemKey(r.stem)}`);

const insQ = db.prepare(
  `INSERT INTO questions
     (id, exam_id, subject_id, topic_id, type, stem, difficulty, explanation, hint,
      source, year, tags, points, is_active, repetition_count, created_at, updated_at)
   VALUES (?, ?, ?, ?, 'mcq', ?, ?, ?, NULL, ?, ?, ?, 1, 1, 1,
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
let scanned = 0,
  inserted = 0,
  skippedDup = 0,
  skippedShape = 0,
  skippedExam = 0,
  skippedNonPast = 0;

const insertMany = db.transaction(() => {
  for (const file of files) {
    let rows;
    try {
      rows = JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch (e) {
      console.warn(`  ! unreadable ${file}: ${e.message}`);
      continue;
    }
    if (!Array.isArray(rows)) continue;

    for (const q of rows) {
      scanned += 1;
      if (String(q.source ?? "") !== "past") {
        skippedNonPast += 1;
        continue;
      }
      const ex = Array.isArray(q.exam) ? q.exam[0] : q.exam;
      const examName = EXAM_ALIASES[ex];
      const examId = examName && exams.get(examName);
      if (!examId) {
        skippedExam += 1;
        continue;
      }

      const opts = q.options && typeof q.options === "object" ? q.options : {};
      const labels = Object.keys(opts);
      const correct = String(q.correctAnswer ?? "").toUpperCase();
      const stem = cleanText(q.question);
      const year = Number(q.year);
      const valid =
        stem.length >= 8 &&
        Number.isFinite(year) &&
        (labels.length === 4 || labels.length === 5) &&
        labels.some((l) => l.toUpperCase() === correct) &&
        labels.every((l) => cleanText(opts[l]).length > 0);
      if (!valid) {
        skippedShape += 1;
        continue;
      }

      const subjName = subjectNameFor(examName, q.subject);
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
      // column order is ... stem, difficulty, explanation, hint, source, year, tags
      insQ.run(
        qid,
        examId,
        subjectId,
        topicId,
        stem,
        ["easy", "medium", "hard"].includes(String(q.difficulty)) ? q.difficulty : "medium",
        explanation,
        "exampadi",
        year,
        q.topic ? JSON.stringify([cleanText(q.topic)]) : "[]",
      );

      labels.forEach((l, i) => {
        insO.run(
          randomUUID(),
          qid,
          l.toUpperCase(),
          cleanText(opts[l]),
          i,
          l.toUpperCase() === correct ? 1 : 0,
        );
      });
      inserted += 1;
    }
  }
});

console.log(`importing from ${dir} (${files.length} files)…`);
insertMany();

/** Recompute how many sittings each stem has appeared in. */
const groups = new Map();
for (const r of db.prepare(`SELECT id, exam_id, stem FROM questions`).all()) {
  const k = `${r.exam_id}|${stemKey(r.stem)}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r.id);
}
const upd = db.prepare(`UPDATE questions SET repetition_count = ? WHERE id = ?`);
const rank = db.transaction(() => {
  for (const ids of groups.values()) for (const id of ids) upd.run(ids.length, id);
});
rank();

const total = db.prepare(`SELECT count(*) n FROM questions`).get().n;
const byExam = db
  .prepare(
    `SELECT e.name, count(*) n FROM questions q JOIN examinations e ON e.id = q.exam_id
      GROUP BY e.id ORDER BY n DESC`,
  )
  .all();

console.log(`\nscanned ${scanned}`);
console.log(`  inserted            ${inserted}`);
console.log(`  skipped duplicate   ${skippedDup}`);
console.log(`  skipped shape       ${skippedShape}`);
console.log(`  skipped exam        ${skippedExam}`);
console.log(`  skipped non-past    ${skippedNonPast}  (seed/generated filler)`);
console.log(`\ntotal questions: ${total}`);
for (const r of byExam) console.log(`  ${r.name.padEnd(14)} ${r.n}`);

console.log(`\nrecent years now:`);
for (const r of db
  .prepare(`SELECT year, count(*) n FROM questions WHERE year >= 2023 GROUP BY year ORDER BY year`)
  .all())
  console.log(`  ${r.year}: ${r.n}`);

db.close();
