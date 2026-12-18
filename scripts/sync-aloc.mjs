#!/usr/bin/env node
/**
 * Push the imported ALOC past questions from the local SQLite file to the
 * remote Cloudflare D1 database.
 *
 * Only the tables the import touches are exported — `subjects` (some boards
 * gain subjects they did not have), `questions` with `source = 'aloc'`, and
 * their `question_options`. Everything uses INSERT OR IGNORE so re-running is
 * safe. Statements are capped at ~60 KB because D1 limits a single statement,
 * and each batch is written to its own file so a failure can be retried
 * without replaying everything.
 *
 *   node scripts/sync-aloc.mjs [--dry-run]
 */
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const DB_FILE = process.env.SQLITE_PATH || join(ROOT, "studyforge.db");
const OUT_DIR = join(ROOT, ".open-next", "d1-aloc");
const MAX_STMT = 60_000;

if (!existsSync(DB_FILE)) {
  console.error(`✗ ${DB_FILE} not found`);
  process.exit(1);
}

const Database = require("better-sqlite3");
const db = new Database(DB_FILE, { readonly: true });

function lit(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Uint8Array || Buffer.isBuffer(v)) return `x'${Buffer.from(v).toString("hex")}'`;
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${String(v).replace(/'/g, "''")}'`;
}

function tableCols(table) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
}

/** Page through a table, emitting INSERT OR IGNORE statements under the cap. */
function exportTable(table, where, params = []) {
  const cols = tableCols(table);
  const colList = cols.map((c) => `"${c}"`).join(", ");
  const chunks = [];
  let pending = [];
  let pendingSize = 0;
  let rows = 0;

  const flush = () => {
    if (pending.length === 0) return;
    chunks.push(`INSERT OR IGNORE INTO "${table}" (${colList}) VALUES ${pending.join(", ")};`);
    pending = [];
    pendingSize = 0;
  };

  const pageSize = 200;
  let offset = 0;
  for (;;) {
    const page = db
      .prepare(
        `SELECT * FROM "${table}" ${where ? `WHERE ${where}` : ""} LIMIT ${pageSize} OFFSET ${offset}`,
      )
      .all(...params);
    if (page.length === 0) break;
    for (const row of page) {
      const tuple = `(${cols.map((c) => lit(row[c])).join(", ")})`;
      if (pendingSize + tuple.length > MAX_STMT) flush();
      pending.push(tuple);
      pendingSize += tuple.length + 1;
      rows += 1;
    }
    flush();
    offset += page.length;
    if (page.length < pageSize) break;
  }
  return { chunks, rows };
}

console.log("exporting…");
const subjects = exportTable("subjects", null);
const questions = exportTable("questions", "source = 'aloc'");
const qids = db
  .prepare(
    `SELECT id FROM questions WHERE source = 'aloc' ORDER BY id`,
  )
  .all()
  .map((r) => r.id);

// Options are keyed off the question ids we just exported; batch the IN list.
const optionCols = tableCols("question_options");
const optionList = optionCols.map((c) => `"${c}"`).join(", ");
const optionChunks = [];
{
  let pending = [];
  let pendingSize = 0;
  const flush = () => {
    if (pending.length === 0) return;
    optionChunks.push(
      `INSERT OR IGNORE INTO "question_options" (${optionList}) VALUES ${pending.join(", ")};`,
    );
    pending = [];
    pendingSize = 0;
  };
  const BATCH = 400;
  for (let i = 0; i < qids.length; i += BATCH) {
    const slice = qids.slice(i, i + BATCH);
    const rows = db
      .prepare(
        `SELECT * FROM question_options WHERE question_id IN (${slice.map(() => "?").join(",")})`,
      )
      .all(...slice);
    for (const row of rows) {
      const tuple = `(${optionCols.map((c) => lit(row[c])).join(", ")})`;
      if (pendingSize + tuple.length > MAX_STMT) flush();
      pending.push(tuple);
      pendingSize += tuple.length + 1;
    }
    flush();
  }
}
const optionRows = db
  .prepare(
    `SELECT count(*) AS c FROM question_options WHERE question_id IN
       (SELECT id FROM questions WHERE source = 'aloc')`,
  )
  .get().c;

console.log(`  subjects          ${subjects.rows}`);
console.log(`  questions         ${questions.rows}`);
console.log(`  question_options  ${optionRows}`);

const all = [...subjects.chunks, ...questions.chunks, ...optionChunks];
const header = `-- StudyForge ALOC past questions → Cloudflare D1\n-- generated ${new Date().toISOString()}\nPRAGMA foreign_keys=OFF;\n\n`;
const body = all.join("\n") + "\n";
console.log(`total ${(body.length / 1024).toFixed(0)} KB in ${all.length} statements`);

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

// Split into ~1 MB files so one bad batch doesn't force a full replay.
const FILES = 1024 * 1024;
const files = [];
let current = "";
let n = 0;
for (const stmt of all) {
  if (current.length + stmt.length > FILES && current) {
    n += 1;
    const f = join(OUT_DIR, `batch-${String(n).padStart(3, "0")}.sql`);
    writeFileSync(f, header + current);
    files.push(f);
    current = "";
  }
  current += stmt + "\n";
}
if (current) {
  n += 1;
  const f = join(OUT_DIR, `batch-${String(n).padStart(3, "0")}.sql`);
  writeFileSync(f, header + current);
  files.push(f);
}
console.log(`wrote ${files.length} batch file(s) to ${OUT_DIR}`);

if (process.argv.includes("--dry-run")) {
  console.log("--dry-run: not applying to D1");
  process.exit(0);
}

// scripts/cf.sh supplies CLOUDFLARE_API_TOKEN/ACCOUNT_ID from .cf.env plus
// the Node 22 toolchain wrangler needs, so go through it rather than reinjecting.
const CF = join(ROOT, "scripts", "cf.sh");

for (const [i, f] of files.entries()) {
  process.stdout.write(`  applying ${i + 1}/${files.length} … `);
  const r = spawnSync(
    "bash",
    [CF, "npx", "wrangler", "d1", "execute", "studyforge", "--remote", "--file", f],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] },
  );
  if (r.status !== 0) {
    console.log("FAILED");
    console.error(String(r.stdout || "") + String(r.stderr || ""));
    console.error(`✗ batch failed: ${f}`);
    process.exit(r.status ?? 1);
  }
  console.log("ok");
}
console.log("✓ all batches applied");
