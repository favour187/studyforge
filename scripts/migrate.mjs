#!/usr/bin/env node
/**
 * Migration runner.
 * - Applies migrations/*.sql in lexical order inside a transaction each.
 * - Records applied migrations in schema_migrations with a checksum.
 * - Fails loudly if a previously applied migration file changed.
 *
 * Usage: node scripts/migrate.mjs
 */
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const MIGRATIONS_DIR = join(ROOT, "migrations");

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(join(ROOT, ".env.local"));
loadEnvFile(join(ROOT, ".env"));

const connectionString = process.env.DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5433/studyforge";

async function main() {
  const client = new pg.Client({ connectionString });
  await client.connect();

  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version     text PRIMARY KEY,
      checksum    text NOT NULL,
      applied_at  timestamptz NOT NULL DEFAULT now(),
      duration_ms integer NOT NULL DEFAULT 0
    )
  `);

  const appliedRes = await client.query("SELECT version, checksum FROM schema_migrations");
  const applied = new Map(appliedRes.rows.map((r) => [r.version, r.checksum]));

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (files.length === 0) {
    console.log("No migration files found.");
    await client.end();
    return;
  }

  let ran = 0;
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex").slice(0, 16);

    if (applied.has(file)) {
      if (applied.get(file) !== checksum) {
        console.error(`\n✖ Migration "${file}" changed after it was applied.`);
        console.error("  Create a new migration instead of editing an applied one.");
        process.exitCode = 1;
        await client.end();
        return;
      }
      continue;
    }

    const started = Date.now();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (version, checksum, duration_ms) VALUES ($1, $2, $3)",
        [file, checksum, Date.now() - started],
      );
      await client.query("COMMIT");
      ran += 1;
      console.log(`✔ ${file} (${Date.now() - started}ms)`);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      console.error(`✖ ${file} failed: ${err.message}`);
      process.exitCode = 1;
      await client.end();
      return;
    }
  }

  if (ran === 0) console.log("Database is up to date.");
  else console.log(`Applied ${ran} migration(s).`);

  await client.end();
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
