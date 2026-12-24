#!/usr/bin/env node
/**
 * Load the catalog mirror into Neon from /tmp/mirror/*.jsonl.
 *
 *   node scripts/neon-catalog-mirror.mjs
 *
 * The catalog (exams, subjects, topics, questions, options, library,
 * classrooms, lessons) is D1-owned; Neon holds a DISPOSABLE copy so the
 * read-failover during D1 quota days is complete. TRUNCATE + reload keeps
 * the mirror exactly in step with the source extraction.
 *
 * NEON_URL comes from .env.local (never committed, never printed).
 */
import { readFileSync, existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const envFile = readFileSync(".env.local", "utf8");
const neonUrl = envFile.match(/^NEON_URL=(.+)$/m)?.[1]?.trim().replace(/^["']|["']$/g, "");
if (!neonUrl || neonUrl.startsWith("YOUR_")) {
  console.error("NEON_URL not found in .env.local");
  process.exit(1);
}
const sql = neon(neonUrl);

const TABLES = [
  "examinations",
  "subjects",
  "topics",
  "questions",
  "question_options",
  "library_texts",
  "classrooms",
  "lesson_segments",
];

const BATCH = 300;

for (const table of TABLES) {
  const file = `/tmp/mirror/${table}.jsonl`;
  if (!existsSync(file)) {
    console.error(`${table}: no jsonl — skipped`);
    continue;
  }
  const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  if (!rows.length) continue;
  const cols = Object.keys(rows[0]);

  await sql(`TRUNCATE TABLE ${table}`);
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const values = [];
    const params = [];
    chunk.forEach((r, ri) => {
      values.push("(" + cols.map((_, ci) => `$${ri * cols.length + ci + 1}`).join(",") + ")");
      cols.forEach((c) => params.push(r[c] === undefined ? null : r[c]));
    });
    await sql(
      `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(",")}) VALUES ${values.join(",")}`,
      params,
    );
  }
  console.log(`${table}: ${rows.length} rows mirrored`);
}
console.log("catalog mirror complete");
