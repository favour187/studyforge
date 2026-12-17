#!/usr/bin/env node
/**
 * Push the local SQLite seed data to the remote Cloudflare D1 database.
 *
 * Reads `studyforge.db` (already migrated + seeded by `npm run db:seed`),
 * renders every row as parameter-free INSERT statements, then applies them
 * with `wrangler d1 execute --remote`.
 *
 * Usage: node scripts/seed-remote.mjs [--dry-run]
 */
import { createRequire } from "node:module";
import { writeFileSync, existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const DB_FILE = process.env.SQLITE_PATH || join(ROOT, "studyforge.db");
const OUT = join(ROOT, ".open-next", "d1-seed.sql");

// tables that hold seed data (skip bookkeeping / autoincrement internals)
const TABLES = [
  "users",
  "profiles",
  "sessions",
  "examinations",
  "subjects",
  "topics",
  "questions",
  "question_options",
  "communities",
  "community_members",
  "community_posts",
  "post_comments",
  "post_reactions",
  "follows",
  "bookmarks",
  "study_plans",
  "plan_tasks",
  "study_sessions",
  "notifications",
  "reminders",
  "question_attempts",
  "exam_attempts",
  "attempt_answers",
];

const Database = require("better-sqlite3");

function lit(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Uint8Array || Buffer.isBuffer(v)) return `x'${Buffer.from(v).toString("hex")}'`;
  if (typeof v === "boolean") return v ? "1" : "0";
  const s = String(v).replace(/'/g, "''");
  return `'${s}'`;
}

function main() {
  if (!existsSync(DB_FILE)) {
    console.error(`✗ ${DB_FILE} not found — run: npm run db:migrate && npm run db:seed`);
    process.exit(1);
  }
  const db = new Database(DB_FILE, { readonly: true });

  const chunks = [];
  let totalRows = 0;

  for (const table of TABLES) {
    const exists = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?")
      .get(table);
    if (!exists) continue;

    const cols = db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
    if (cols.length === 0) continue;
    const colList = cols.map((c) => `"${c}"`).join(", ");

    // page through the table so we never hold it all in memory, and emit
    // INSERT statements no larger than ~60 KB (D1 caps a single statement)
    const pageSize = 250;
    let offset = 0;
    let pending = [];
    let pendingSize = 0;

    const flush = () => {
      if (pending.length === 0) return;
      chunks.push(
        `INSERT OR IGNORE INTO "${table}" (${colList}) VALUES ${pending.join(", ")};`,
      );
      pending = [];
      pendingSize = 0;
    };

    for (;;) {
      const rows = db
        .prepare(`SELECT * FROM "${table}" LIMIT ${pageSize} OFFSET ${offset}`)
        .all();
      if (rows.length === 0) break;

      for (const row of rows) {
        const tuple = `(${cols.map((c) => lit(row[c])).join(", ")})`;
        if (pendingSize + tuple.length > 60_000) flush();
        pending.push(tuple);
        pendingSize += tuple.length + 1;
        totalRows += 1;
      }
      flush();

      offset += rows.length;
      if (rows.length < pageSize) break;
    }
    const count = db.prepare(`SELECT count(*) AS c FROM "${table}"`).get().c;
    console.log(`  ${table.padEnd(22)} ${count}`);
  }

  db.close();

  const header = `-- StudyForge seed data → Cloudflare D1\n-- generated ${new Date().toISOString()}\nPRAGMA foreign_keys=OFF;\n\n`;
  const sql = header + chunks.join("\n") + "\n";

  const dir = dirname(OUT);
  require("node:fs").mkdirSync(dir, { recursive: true });
  writeFileSync(OUT, sql);
  console.log(`\nwrote ${OUT} (${(sql.length / 1024).toFixed(0)} KB, ${chunks.length} statements, ${totalRows} rows)`);

  if (process.argv.includes("--dry-run")) {
    console.log("--dry-run: not applying to D1");
    return;
  }

  const env = {
    ...process.env,
    PATH: `${process.env.HOME}/.cache/node22/bin:${process.env.PATH}`,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    CI: "true",
  };
  const r = spawnSync(
    "npx",
    ["wrangler", "d1", "execute", "studyforge", "--remote", "--file", OUT],
    { cwd: ROOT, stdio: "inherit", env },
  );
  if (r.status !== 0) {
    console.error("✗ wrangler d1 execute failed");
    process.exit(r.status ?? 1);
  }
  try {
    rmSync(OUT);
  } catch {
    /* keep it for inspection */
  }
  console.log("✔ seed data applied to remote D1");
}

main();
