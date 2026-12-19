#!/usr/bin/env node
/**
 * Failover buffer health: unsynced rows per mirrored table, last sync info.
 *
 *   NEON_URL='postgres://…' node scripts/neon-status.mjs
 */
import { neon } from "@neondatabase/serverless";

const url = process.env.NEON_URL;
if (!url || /^YOUR_[A-Z0-9_]+$/.test(url)) {
  console.error("Set NEON_URL to your Neon connection string.");
  process.exit(1);
}
const sql = neon(url);

const tables = [
  "users",
  "profiles",
  "sessions",
  "password_reset_tokens",
  "room_participants",
  "room_messages",
  "whiteboard_documents",
  "whiteboard_events",
  "exam_attempts",
  "attempt_answers",
  "rate_limits",
];

console.log("Unsynced rows (waiting to pour back into D1):");
let total = 0;
for (const t of tables) {
  const hasCol = t !== "rate_limits";
  const q = hasCol
    ? `SELECT COUNT(*)::int AS n FROM ${t} WHERE neon_synced_at IS NULL`
    : `SELECT COUNT(*)::int AS n FROM ${t}`;
  const [{ n }] = await sql.query(q);
  total += n;
  if (n > 0) console.log(`  ${t.padEnd(24)} ${String(n).padStart(6)}`);
}
if (total === 0) console.log("  (none — buffer is drained)");

const meta = await sql.query("SELECT key, value FROM failover_meta ORDER BY key");
for (const m of meta) {
  console.log(`${m.key}: ${m.value}`);
}
