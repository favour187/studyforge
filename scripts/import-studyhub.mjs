#!/usr/bin/env node
/**
 * Import WAEC papers from the studyhubv2 data file.
 *
 * Source: github.com/Viktor-Kode/studyhubv2 — `lib/data/waecExamData.json`.
 * Shape is nested by subject and year rather than a flat list:
 *
 *   exams.waec.subjects.<Subject>.years.<YYYY>.questions[]
 *     → { no, topic, question, options: {A..D}, answer, explanation }
 *
 * This is the only free source found that carries WAEC 2023, which this
 * product had none of.
 *
 * NOTE ON LICENCE: that repository ships no LICENSE file. The rows are WAEC
 * past-paper content either way, so they are recorded under
 * `source = 'studyhubv2'` so provenance stays visible rather than blending
 * into the rest of the bank.
 *
 *   node scripts/import-studyhub.mjs <file.json>
 *
 * Idempotent on exam|subject|year|normalised stem.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
const DB_FILE = process.env.SQLITE_PATH || join(process.cwd(), "studyforge.db");
const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/import-studyhub.mjs <waecExamData.json>");
  process.exit(1);
}

const Database = require("better-sqlite3");
const db = new Database(DB_FILE);

const EXAM_NAME = "WAEC";

const slug = (s) =>
  s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const stemKey = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 90);

/** Keeps the <u>/<i>/<br> markup the CBT renderer understands; drops the rest. */
function cleanText(s) {
  return String(s ?? "")
    .replace(/\\[([]/g, "")
    .replace(/\\[)\]]/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const exam = db.prepare(`SELECT id FROM examinations WHERE name = ?`).get(EXAM_NAME);
if (!exam) {
  console.error(`✗ examination "${EXAM_NAME}" not found`);
  process.exit(1);
}

const subjects = new Map();
for (const r of db.prepare(`SELECT id, exam_id, name FROM subjects WHERE exam_id = ?`).all(exam.id))
  subjects.set(r.name.toLowerCase(), r.id);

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

function ensureSubject(name) {
  const key = name.toLowerCase();
  if (subjects.has(key)) return subjects.get(key);
  const id = randomUUID();
  insSubject.run(id, exam.id, name, slug(name));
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

const doc = JSON.parse(readFileSync(file, "utf8"));
const waec = doc?.exams?.waec?.subjects;
if (!waec || typeof waec !== "object") {
  console.error("✗ unexpected shape: exams.waec.subjects missing");
  process.exit(1);
}

let scanned = 0,
  inserted = 0,
  skippedDup = 0,
  skippedShape = 0;

const run = db.transaction(() => {
  for (const [subjectName, subjectData] of Object.entries(waec)) {
    const years = subjectData?.years ?? {};
    for (const [yearStr, yearData] of Object.entries(years)) {
      const year = Number(yearStr);
      if (!Number.isFinite(year)) continue;
      for (const q of yearData?.questions ?? []) {
        scanned += 1;
        const opts = q.options && typeof q.options === "object" ? q.options : {};
        const labels = Object.keys(opts);
        const correct = String(q.answer ?? "").toUpperCase();
        const stem = cleanText(q.question);
        const valid =
          stem.length >= 8 &&
          labels.length >= 4 &&
          labels.some((l) => l.toUpperCase() === correct) &&
          labels.every((l) => cleanText(opts[l]).length > 0);
        if (!valid) {
          skippedShape += 1;
          continue;
        }

        const subjectId = ensureSubject(cleanText(subjectName));
        const key = `${exam.id}|${subjectId}|${year}|${stemKey(stem)}`;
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
          exam.id,
          subjectId,
          topicId,
          stem,
          explanation,
          "studyhubv2",
          year,
          q.topic ? JSON.stringify([cleanText(q.topic)]) : "[]",
        );

        labels.forEach((l, i) => {
          insO.run(
            randomUUID(),
            qid,
            l.toUpperCase().slice(0, 1),
            cleanText(opts[l]),
            i,
            l.toUpperCase() === correct ? 1 : 0,
          );
        });
        inserted += 1;
      }
    }
  }
});

console.log(`importing ${file}…`);
run();

/** Recompute repetition_count now the bank has changed shape. */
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

console.log(`\nscanned ${scanned}`);
console.log(`  inserted          ${inserted}`);
console.log(`  skipped duplicate ${skippedDup}`);
console.log(`  skipped shape     ${skippedShape}`);

console.log(`\ntotal questions: ${db.prepare("SELECT count(*) n FROM questions").get().n}`);
console.log(`WAEC by year:`);
for (const r of db
  .prepare(
    `SELECT q.year, count(*) n FROM questions q JOIN examinations e ON e.id = q.exam_id
      WHERE e.name = 'WAEC' AND q.year >= 2020 GROUP BY q.year ORDER BY q.year`,
  )
  .all())
  console.log(`  ${r.year}: ${r.n}`);

db.close();
