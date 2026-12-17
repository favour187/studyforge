#!/usr/bin/env node
/**
 * SQLite (local / D1-file) database CLI — the Postgres stack is gone.
 *
 *   node scripts/sqlite.mjs migrate   apply migrations/sqlite/*.sql in order
 *   node scripts/sqlite.mjs seed      idempotent seed (+ --demo progress data)
 *   node scripts/sqlite.mjs reset     drop the file, migrate, seed --demo
 *   node scripts/sqlite.mjs status    show applied migrations + row counts
 */
import { readFileSync, readdirSync, existsSync, rmSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const MIGRATIONS_DIR = join(ROOT, "migrations", "sqlite");
const DB_FILE = process.env.SQLITE_PATH || join(ROOT, "studyforge.db");

const Database = require("better-sqlite3");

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

function open({ create = true } = {}) {
  if (!create && !existsSync(DB_FILE)) return null;
  const db = new Database(DB_FILE);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  return db;
}

function ensureTracking(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    checksum TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
}

function migrate() {
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  if (files.length === 0) throw new Error(`no .sql files in ${MIGRATIONS_DIR}`);
  const db = open();
  ensureTracking(db);
  let applied = 0;
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex").slice(0, 16);
    const row = db.prepare("SELECT checksum FROM schema_migrations WHERE name = ?").get(file);
    if (row) {
      if (row.checksum !== checksum) {
        throw new Error(`migration ${file} changed after being applied (checksum mismatch)`);
      }
      continue;
    }
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (name, checksum) VALUES (?, ?)").run(file, checksum);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`migration ${file} failed: ${err.message}`);
    }
    applied++;
    console.log(`  applied ${file}`);
  }
  db.close();
  console.log(applied ? `migrated: ${applied} new` : "migrated: already up to date");
}

function status() {
  if (!existsSync(DB_FILE)) {
    console.log(`no database at ${DB_FILE} — run: node scripts/sqlite.mjs migrate`);
    return;
  }
  const db = open();
  ensureTracking(db);
  const applied = db.prepare("SELECT name, applied_at FROM schema_migrations ORDER BY name").all();
  console.log(`database: ${DB_FILE} (${statSync(DB_FILE).size} bytes)`);
  console.log(`migrations applied: ${applied.length}`);
  for (const a of applied) console.log(`  ✓ ${a.name}  ${a.applied_at}`);
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all();
  console.log(`tables: ${tables.length}`);
  for (const t of tables) {
    const n = db.prepare(`SELECT count(*) AS c FROM "${t.name}"`).get().c;
    if (n > 0) console.log(`  ${t.name}: ${n}`);
  }
  db.close();
}

function reset() {
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = DB_FILE + suffix;
    if (existsSync(f)) rmSync(f);
  }
  console.log(`removed ${DB_FILE}`);
  migrate();
  seed(true);
}

function seed(demo = process.argv.includes("--demo")) {
  const { spawnSync } = require("node:child_process");
  const args = [join(ROOT, "scripts", "seed.mjs")];
  if (demo) args.push("--demo");
  const r = spawnSync(process.execPath, args, { stdio: "inherit", cwd: ROOT });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const cmd = process.argv[2] || "status";
try {
  if (cmd === "migrate") migrate();
  else if (cmd === "seed") seed();
  else if (cmd === "reset") reset();
  else if (cmd === "status") status();
  else {
    console.error(`unknown command: ${cmd}\nusage: node scripts/sqlite.mjs migrate|seed|reset|status`);
    process.exit(1);
  }
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exit(1);
}
