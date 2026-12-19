#!/usr/bin/env node
/**
 * Apply the Neon failover schema (migrations/neon/001_failover.sql) to the
 * Neon project given by NEON_URL.
 *
 *   NEON_URL='postgres://…' node scripts/neon-setup.mjs
 *
 * Safe to re-run: every statement is IF NOT EXISTS / idempotent. The URL is
 * never printed — only its host.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { neon } from "@neondatabase/serverless";

const here = dirname(fileURLToPath(import.meta.url));
const url = process.env.NEON_URL;

if (!url || /^YOUR_[A-Z0-9_]+$/.test(url)) {
  console.error("Set NEON_URL to your Neon connection string (postgres://user:pass@host/db?sslmode=require).");
  process.exit(1);
}

const host = (() => {
  try {
    return new URL(url).host;
  } catch {
    return "(unparsable)";
  }
})();

const sql = neon(url);

const ddlPath = join(here, "..", "migrations", "neon", "001_failover.sql");
const ddl = readFileSync(ddlPath, "utf8");

// Split on semicolons that end a line (statements contain none internally).
const statements = ddl
  .split(/;\s*(?:\n|--.*\n)*$/m)
  .map((s) => s.trim())
  .filter((s) => s.length > 0 && !s.startsWith("--"));

let applied = 0;
for (const stmt of statements) {
  await sql(stmt + ";");
  applied += 1;
}

const [{ n }] = await sql("SELECT COUNT(*)::int AS n FROM failover_meta");
console.log(`Neon failover schema applied: ${applied} statements (${host}).`);
console.log(`failover_meta rows: ${n}. Mirror is ready.`);
