/**
 * Import real past questions from the ALOC dump.
 *
 * Source: github.com/Seunope/aloc-endpoints — `storage/backups/*.sql`, an
 * MIT-licensed MySQL dump of a Nigerian CBT platform's question bank. Each
 * subject is its own table with `question`, `optionA..D`, `answer`,
 * `examtype` and `examyear`, i.e. exactly the shape this app needs.
 *
 *   node scripts/import-aloc.mjs /tmp/aloc.sql
 *
 * Rows are skipped when the answer or all four options are missing, or when
 * the subject/exam pair has no home in this app. Re-running is safe: a
 * question already present for the same exam, subject, year and stem is left
 * alone, and repetition_count is recomputed at the end either way.
 */
import Database from "better-sqlite3";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";

const DB_PATH = process.env.SQLITE_PATH || "studyforge.db";
const dumpPath = process.argv[2];

if (!dumpPath || !existsSync(dumpPath)) {
  console.error("usage: node scripts/import-aloc.mjs <aloc-backup.sql>");
  process.exit(1);
}

/* --------------------------------------------------------------- mapping */

/** ALOC subject table -> the subject name used in this app. */
const SUBJECT_NAMES = {
  accounting: "Accounting",
  biology: "Biology",
  chemistry: "Chemistry",
  civiledu: "Civic Education",
  commerce: "Commerce",
  crk: "Christian Religious Knowledge",
  currentaffairs: "Current Affairs",
  economics: "Economics",
  english: "Use of English",
  englishlit: "Literature-in-English",
  geography: "Geography",
  government: "Government",
  history: "History",
  insurance: "Insurance",
  irk: "Islamic Religious Knowledge",
  mathematics: "Mathematics",
  physics: "Physics",
  generalknowledge: "General Knowledge",
  generalknwbrag: "General Knowledge",
};

/** ALOC examtype -> examinations.slug. */
const EXAM_SLUGS = {
  utme: "jamb",
  wassce: "waec",
  neco: "neco",
  "post-utme": "post-utme",
  "post-utme-aaua": "post-utme",
  "posr-utme-aaua": "post-utme", // typo in the source data
};

/** Tables that are not academic subjects (the platform's own game content). */
const SKIP_TABLES = new Set([
  "api_call_ip_address",
  "report_question",
  "report_question_type",
  "entertainment",
  "fashion",
  "naijafb",
  "socialfb",
  "sport",
  "sportfb",
  "proentertainment",
  "progeneral",
  "propolitic",
  "prosport",
  "protechy",
]);

/* -------------------------------------------------------------- parsing */

function splitTuples(s) {
  const rows = [];
  let cur = "";
  let inq = false;
  let esc = false;
  let depth = 0;
  for (const c of s) {
    if (inq) {
      if (esc) {
        cur += c;
        esc = false;
      } else if (c === "\\") {
        esc = true;
        cur += c;
      } else if (c === "'") {
        inq = false;
      } else {
        cur += c;
      }
    } else if (c === "'") {
      inq = true;
    } else if (c === "(") {
      depth += 1;
      if (depth === 1) cur = "";
      else cur += c;
    } else if (c === ")") {
      depth -= 1;
      if (depth === 0) rows.push(cur);
      else cur += c;
    } else if (depth > 0) {
      cur += c;
    }
  }
  return rows;
}

function parseRow(r) {
  const vals = [];
  let cur = "";
  let inq = false;
  let esc = false;
  for (const c of r) {
    if (inq) {
      if (esc) {
        cur += c;
        esc = false;
      } else if (c === "\\") {
        esc = true;
      } else if (c === "'") {
        inq = false;
      } else {
        cur += c;
      }
    } else if (c === "'") {
      inq = true;
    } else if (c === ",") {
      vals.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  vals.push(cur);
  return vals;
}

function unescapeMysql(s) {
  return String(s ?? "")
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, "\\")
    .trim();
}

const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function normaliseStem(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/* ----------------------------------------------------------------- main */

const sql = readFileSync(dumpPath, "utf8");
const db = new Database(DB_PATH);

const tables = [...sql.matchAll(/CREATE TABLE `([a-z_]+)` \((.*?)\) ENGINE/gs)].map((m) => ({
  name: m[1],
  body: m[2],
}));
const subjectTables = tables.filter(
  (t) => t.body.includes("`question`") && !SKIP_TABLES.has(t.name) && SUBJECT_NAMES[t.name],
);

const exams = new Map(
  db.prepare("SELECT id, slug FROM examinations").all().map((r) => [r.slug, r.id]),
);
const subjects = new Map(
  db
    .prepare("SELECT id, exam_id, slug FROM subjects")
    .all()
    .map((r) => [`${r.exam_id}|${r.slug}`, r.id]),
);

function ensureSubject(examId, name) {
  const slug = slugify(name);
  const key = `${examId}|${slug}`;
  let id = subjects.get(key);
  if (id) return id;
  id = createHash("sha1").update(key).digest("hex").slice(0, 32);
  id = `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-a${id.slice(17, 20)}-${id.slice(20, 32)}`;
  db.prepare(
    `INSERT OR IGNORE INTO subjects (id, exam_id, slug, name, position) VALUES (?, ?, ?, ?, 99)`,
  ).run(id, examId, slug, name);
  subjects.set(key, id);
  return id;
}

const existing = new Set(
  db
    .prepare(
      `SELECT q.year AS y, q.stem AS s, e.slug AS ex, s.slug AS sub
         FROM questions q
         JOIN examinations e ON e.id = q.exam_id
         JOIN subjects s ON s.id = q.subject_id
        WHERE q.source = 'aloc'`,
    )
    .all()
    .map((r) => `${r.ex}|${r.sub}|${r.y}|${normaliseStem(r.s)}`),
);

const insertQ = db.prepare(
  `INSERT OR IGNORE INTO questions
     (id, exam_id, subject_id, type, stem, difficulty, explanation, source, year, tags, points, is_active)
   VALUES (?, ?, ?, 'mcq', ?, ?, ?, 'aloc', ?, '{}', 1, 1)`,
);
const insertO = db.prepare(
  `INSERT OR IGNORE INTO question_options (id, question_id, label, text, is_correct, position)
   VALUES (?, ?, ?, ?, ?, ?)`,
);

let seen = 0;
let inserted = 0;
let skippedNoAnswer = 0;
let skippedMapped = 0;
let skippedDup = 0;

const tx = db.transaction(() => {
  for (const t of subjectTables) {
    const bodyMatch = sql.match(new RegExp("INSERT INTO `" + t.name + "` VALUES ([\\s\\S]*?);\\n"));
    if (!bodyMatch) continue;
    const rows = splitTuples(bodyMatch[1]);

    for (const raw of rows) {
      const v = parseRow(raw);
      // id, question, optionA..D, section, image, answer, solution, examtype, examyear
      if (v.length < 12) continue;
      const stem = unescapeMysql(v[1]);
      const opts = [v[2], v[3], v[4], v[5]].map(unescapeMysql);
      const answer = unescapeMysql(v[8]).toLowerCase().replace(/[^a-d]/g, "");
      const solution = unescapeMysql(v[9]);
      const examtype = unescapeMysql(v[10]).toLowerCase();
      const yearRaw = unescapeMysql(v[11]);
      if (!stem || stem.length < 8) continue;

      const examSlug = EXAM_SLUGS[examtype];
      if (!examSlug) {
        skippedMapped += 1;
        continue;
      }
      const examId = exams.get(examSlug);
      if (!examId) {
        skippedMapped += 1;
        continue;
      }
      const year = Number.parseInt(yearRaw, 10);
      if (!Number.isInteger(year) || year < 1980 || year > 2030) continue;
      if (!answer || opts.some((o) => !o)) {
        skippedNoAnswer += 1;
        continue;
      }

      const subjectId = ensureSubject(examId, SUBJECT_NAMES[t.name]);
      const subSlug = slugify(SUBJECT_NAMES[t.name]);
      const dedupKey = `${examSlug}|${subSlug}|${year}|${normaliseStem(stem)}`;
      seen += 1;
      if (existing.has(dedupKey)) {
        skippedDup += 1;
        continue;
      }

      const qid = uuidLike(stem + examSlug + year + t.name);
      const r = insertQ.run(qid, examId, subjectId, stem, "medium", solution || null, year);
      if (r.changes === 0) {
        skippedDup += 1;
        continue;
      }
      const correctIdx = ["a", "b", "c", "d"].indexOf(answer);
      opts.forEach((text, i) => {
        insertO.run(uuidLike(`${qid}:${i}`), qid, "ABCD"[i], text, i === correctIdx ? 1 : 0, i);
      });
      existing.add(dedupKey);
      inserted += 1;
    }
  }
});

function uuidLike(seed) {
  const h = createHash("sha1").update(String(seed)).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

tx();

/* ------------------------------------------- recompute repetition_count */
// Same stem, same exam+subject, across different years => it recycles.
const rep = db.prepare(
  `WITH dupes AS (
     SELECT exam_id, subject_id, lower(replace(replace(replace(replace(stem,' ',''),',',''),'.',''),';','')) AS k,
            COUNT(DISTINCT year) AS years
       FROM questions
      WHERE is_active AND stem IS NOT NULL
      GROUP BY exam_id, subject_id, k
      HAVING COUNT(DISTINCT year) > 1
   )
   UPDATE questions SET repetition_count = (
     SELECT d.years FROM dupes d
      WHERE d.exam_id = questions.exam_id
        AND d.subject_id = questions.subject_id
        AND d.k = lower(replace(replace(replace(replace(questions.stem,' ',''),',',''),'.',''),';',''))
   )
   WHERE EXISTS (
     SELECT 1 FROM dupes d
      WHERE d.exam_id = questions.exam_id
        AND d.subject_id = questions.subject_id
        AND d.k = lower(replace(replace(replace(replace(questions.stem,' ',''),',',''),'.',''),';',''))
   )`,
);
const repRun = rep.run();

const stats = db
  .prepare(
    `SELECT count(*) AS n,
            SUM(CASE WHEN year BETWEEN 2000 AND 2026 THEN 1 ELSE 0 END) AS modern,
            MIN(year) AS y0, MAX(year) AS y1,
            SUM(CASE WHEN repetition_count > 1 THEN 1 ELSE 0 END) AS repeated
       FROM questions WHERE is_active`,
  )
  .get();

console.log(`rows scanned      ${seen}`);
console.log(`inserted          ${inserted}`);
console.log(`skipped (dup)     ${skippedDup}`);
console.log(`skipped (no A-D)  ${skippedNoAnswer}`);
console.log(`skipped (exam)    ${skippedMapped}`);
console.log(`repetition updated ${repRun.changes}`);
console.log(
  `totals            ${stats.n} active questions, ${stats.modern} from 2000-2026, years ${stats.y0}-${stats.y1}, ${stats.repeated} flagged as repeated`,
);

const byExam = db
  .prepare(
    `SELECT e.name, count(*) n FROM questions q JOIN examinations e ON e.id=q.exam_id
      WHERE q.is_active GROUP BY e.id ORDER BY n DESC`,
  )
  .all();
console.log("by exam:");
for (const r of byExam) console.log(`   ${r.name.padEnd(14)} ${r.n}`);

db.close();
