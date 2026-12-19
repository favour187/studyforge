#!/usr/bin/env node
/**
 * Offline self-test for the SQLite→Postgres translation used by the Neon
 * failover driver. No database needed: assertions on strings only.
 *
 *   npx tsx scripts/neon-selftest.mjs
 */
import { translateSqlForNeon, toDollarPlaceholders } from "../src/lib/failover";

let pass = 0;
let fail = 0;
function check(name, input, ...mustContain) {
  const out = toDollarPlaceholders(translateSqlForNeon(input));
  const missing = mustContain.filter((m) => !out.includes(m));
  if (missing.length === 0) {
    pass += 1;
    console.log(`  ok  ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${name}`);
    console.log(`        wanted: ${JSON.stringify(missing)}`);
    console.log(`        got:    ${JSON.stringify(out)}`);
  }
}

// 1. sessions insert — parametric interval (the auth hot path)
check(
  "parametric interval",
  `INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at)
   VALUES (?,?,?,?,'x')` .replace("'x'", "datetime('now', '+' || ? || ' days')"),
  "$5::int * interval '1 day'",
  "to_char((now() + ($5::int * interval '1 day')) at time zone 'utc','YYYY-MM-DD HH24:MI:SS')",
);

// 2. bare datetime('now') — quoted strings and comments must survive
check(
  "bare datetime + string safety",
  `UPDATE sessions SET last_seen_at = datetime('now')
    WHERE id = ? AND last_seen_at < datetime('now') - interval '5 minutes' -- keep 'now' literal`,
  "to_char((now() at time zone 'utc'),'YYYY-MM-DD HH24:MI:SS')",
  "- interval '5 minutes'",
  "$1",
);

// 3. fixed interval
check(
  "fixed interval",
  `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES (?,?,?,datetime('now', '+30 minutes'))`,
  "now() + interval '30 minute'",
  "$4" === "$4" ? "to_char((now() + interval '30 minute') at time zone 'utc','YYYY-MM-DD HH24:MI:SS')" : "",
);

// 4. dynamic minus interval (analytics reads)
check(
  "dynamic minus interval",
  `SELECT * FROM exam_attempts WHERE created_at > datetime('now', '-' || ? || ' days')`,
  "now() - ($1::int * interval '1 day'))",
);

// 5. strftime epoch with nested datetime
check(
  "strftime epoch nested",
  `SELECT strftime('%s', COALESCE(ended_at, datetime('now'))) AS secs FROM study_sessions`,
  "extract(epoch from (COALESCE(ended_at, to_char((now() at time zone 'utc'),'YYYY-MM-DD HH24:MI:SS')))::timestamp)::bigint",
);

// 6. strftime date formats
check(
  "strftime date",
  `SELECT strftime('%Y-%m-%d', t.scheduled_date) AS d FROM plan_tasks t`,
  "to_char((t.scheduled_date)::timestamp, 'YYYY-MM-DD')",
);

// 7. dollar renumbering with placeholders interleaved
const numbered = toDollarPlaceholders(`INSERT INTO room_messages (room_id, user_id, kind, body) VALUES (?, ?, ?, ?)`);
if (numbered === `INSERT INTO room_messages (room_id, user_id, kind, body) VALUES ($1, $2, $3, $4)`) {
  pass += 1;
  console.log("  ok  dollar renumbering");
} else {
  fail += 1;
  console.log(`  FAIL  dollar renumbering: ${numbered}`);
}

// 8. question marks inside string literals must NOT be touched
const literal = toDollarPlaceholders(`SELECT * FROM room_messages WHERE body = 'what? really?' AND id = ?`);
if (literal.includes("'what? really?'") && literal.includes("= $1") && !literal.includes("$2")) {
  pass += 1;
  console.log("  ok  literal question mark untouched");
} else {
  fail += 1;
  console.log(`  FAIL  literal question mark: ${literal}`);
}

// 9. upsert passes through (both dialects share the syntax)
check(
  "upsert passthrough",
  `INSERT INTO room_participants (room_id, user_id, role, status, write_access, joined_at)
   VALUES (?, ?, 'participant', 'active', ?, datetime('now'))
   ON CONFLICT (room_id, user_id) DO UPDATE SET write_access = excluded.write_access`,
  "ON CONFLICT (room_id, user_id) DO UPDATE SET write_access = excluded.write_access",
  "$3",
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
