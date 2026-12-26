/**
 * Neon failover — keeps StudyForge writable while D1's free-tier daily
 * row-write quota is exhausted (resets 00:00 UTC).
 *
 * The contract, in one paragraph: reads keep coming from D1, because the
 * write quota never blocks reads. When a D1 WRITE fails with the quota
 * error, the statement is translated from SQLite to Postgres and written to
 * a Neon mirror instead. `src/lib/syncback.ts` (daily cron at 00:13 UTC, a
 * lazy trigger on the first recovered D1 write, or a manual script) copies
 * the buffered rows back into D1 and stamps them `neon_synced_at`, after
 * which Neon rows are invisible to reads again — one timeline, no forks.
 *
 * Everything here is inert until `NEON_URL` holds a real connection string
 * (a `YOUR_*` placeholder counts as unset), so deploying this changes
 * nothing until the mirror is wired up.
 */
import { query as d1Query, queryOne as d1QueryOne, revive, getBoundEnv, normalizeParams, type QueryResultRow } from "./db";

/* ------------------------------------------------------------------- env */

const PLACEHOLDER_RE = /^YOUR_[A-Z0-9_]+$/;

/**
 * Env resolution that works in every scope, in this order:
 *   1. `bindRuntimeEnv` (DO / scheduled — no request scope exists there)
 *   2. the OpenNext request-scope env, captured once per isolate
 *   3. `process.env` (Node scripts, `next dev`; OpenNext also mirrors the
 *      Worker env there once initialised)
 */
let cfEnvCache: Record<string, unknown> | null = null;

async function ensureFailoverEnv(): Promise<void> {
  if (cfEnvCache !== null) return;
  try {
    const mod = (await import("@opennextjs/cloudflare")) as unknown as {
      getCloudflareContext?: () => { env?: Record<string, unknown> };
    };
    cfEnvCache = mod?.getCloudflareContext?.()?.env ?? {};
  } catch {
    cfEnvCache = {};
  }
}

function envValue(key: string): string | undefined {
  const bound = getBoundEnv()?.[key];
  if (typeof bound === "string" && bound) return bound;
  const cf = cfEnvCache?.[key];
  if (typeof cf === "string" && cf) return cf;
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[key];
}

export function neonUrl(): string | null {
  const v = envValue("NEON_URL");
  if (!v || PLACEHOLDER_RE.test(v)) return null;
  return v;
}

export function isNeonConfigured(): boolean {
  return neonUrl() !== null;
}

/** Drill switch: force every D1 write onto Neon without waiting for quota. */
export function isWriteForced(): boolean {
  return isNeonConfigured() && envValue("FAILOVER_FORCE") === "1";
}

export function isWriteStatement(sql: string): boolean {
  return /^\s*(insert|update|delete|replace)\b/i.test(sql);
}

/* ---------------------------------------------------------- quota state */

const QUOTA_RE = /free tier daily row (write|read) limit/i;

export function isD1QuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return QUOTA_RE.test(msg);
}

let missRetryUntil = 0;
let pendingWrites = 0;
let lastQuotaFailure = 0;
/** While set, every write in this isolate goes straight to the mirror. */
let writePinUntil = 0;

function markQuotaFailure(): void {
  lastQuotaFailure = Date.now();
  // After an outage ends, sessions/users/messages created during it still
  // live only in Neon until syncback lands. Keep coalescing reads for a
  // generous window so nobody is logged out or invisible in that gap.
  missRetryUntil = Date.now() + 26 * 3600_000;
  // Writes stay on the mirror for 10 minutes at a time: long enough that a
  // whole operation (parent + children, e.g. an attempt and its answers)
  // lands in ONE store even while D1 enforcement is intermittent, short
  // enough to self-heal within minutes of D1 really recovering.
  writePinUntil = Date.now() + 10 * 60_000;
  windowCacheUntil = missRetryUntil;
  // Publish the window so OTHER isolates (the Durable Object, other Worker
  // instances) know an outage is on without having to fail a write first.
  void persistOutageFlag();
}

/* ------------------------------------------------- shared window state */

// The failover window is isolate state, but a DO or another Worker instance
// must learn about an outage without failing a write of its own. The flag
// lives in Neon (`failover_meta.outage_until`) and is probed at most once a
// minute per isolate — one cheap query, cached in memory.
let windowCacheUntil = 0;
let windowCacheCheckedAt = 0;
let windowCacheActive = false;

async function persistOutageFlag(): Promise<void> {
  try {
    await neonQuery(
      `INSERT INTO failover_meta (key, value, updated_at) VALUES ('outage_until', $1, now())
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`,
      [String(windowCacheUntil)],
    );
  } catch {
    /* the local cache still works */
  }
}

/**
 * True while rows written during a quota outage may still live only in
 * Neon. Answers "should a D1 miss also look in Neon?".
 */
export async function failoverWindowActive(): Promise<boolean> {
  if (isWriteForced()) return true;
  if (!isNeonConfigured()) return false;
  if (Date.now() < windowCacheUntil) return true;
  if (Date.now() - windowCacheCheckedAt < 60_000) return windowCacheActive;
  windowCacheCheckedAt = Date.now();
  try {
    const rows = await neonQuery<{ value: string }>(
      `SELECT value FROM failover_meta WHERE key = 'outage_until'`,
    );
    const until = Number(rows[0]?.value ?? 0);
    windowCacheActive = until > Date.now();
    if (windowCacheActive) windowCacheUntil = until;
  } catch {
    windowCacheActive = false;
  }
  return windowCacheActive;
}

let syncInFlight = false;
let lastLazySync = 0;
let syncbackMode = false;

/**
 * While syncback runs, the failover driver must be OFF: a D1 write that
 * fails mid-sync has to surface as an error (skip / retry), never get
 * buffered back into the very store being drained — otherwise rows get
 * marked synced while still living only in Neon.
 */
export function setSyncbackMode(on: boolean): void {
  syncbackMode = on;
}

/** Called by db.ts whenever a D1 write succeeds — recovery detection. */
export function noteD1WriteSuccess(): void {
  // Recovery detection. Two states mean "D1 may be back while the buffer is
  // still undrained": this isolate failed a write earlier, OR the shared
  // outage window is still open (a DIFFERENT isolate failed — this one has
  // no local memory of it). Without the second case, isolates that never
  // saw the failure succeed forever and the buffer waits for the cron.
  const failedHere = pendingWrites > 0 || lastQuotaFailure !== 0;
  if (!failedHere && !windowCacheActive) return;
  if (syncInFlight || Date.now() - lastLazySync < 10 * 60_000) return;
  lastLazySync = Date.now();
  void runLazySyncback();
}

async function runLazySyncback(): Promise<void> {
  if (!isNeonConfigured()) return;
  syncInFlight = true;
  try {
    const { runSyncback } = await import("./syncback");
    await runSyncback("lazy-recovery");
  } catch {
    /* syncback logs its own errors; never break the request that hosted it */
  } finally {
    syncInFlight = false;
  }
}

/** Zero the isolate's pending counter after a fully successful syncback. */
export function clearPendingWrites(): void {
  pendingWrites = 0;
  lastQuotaFailure = 0;
  writePinUntil = 0;
  windowCacheUntil = 0;
  windowCacheActive = false;
  windowCacheCheckedAt = Date.now();
  // Publish the closed window so every isolate stops coalescing within a minute.
  void neonQuery(`UPDATE failover_meta SET value = '0', updated_at = now() WHERE key = 'outage_until'`).catch(
    () => {},
  );
}

export function isSyncInFlight(): boolean {
  return syncInFlight;
}

/* ----------------------------------------------------- neon driver (HTTP) */

type NeonSql = { query: (query: string, params?: unknown[]) => Promise<Record<string, unknown>[]> };
let sqlFn: NeonSql | null = null;

async function neonExec(sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  const url = neonUrl();
  if (!url) throw new Error("Neon failover is not configured");
  if (!sqlFn) {
    const mod = (await import("@neondatabase/serverless")) as unknown as { neon: (u: string) => NeonSql };
    sqlFn = mod.neon(url);
  }
  // A stalled Neon request must never stall a request or a WebSocket frame:
  // every call races an 8s deadline and surfaces as an error (callers catch).
  const call = sqlFn.query(sql, params);
  const deadline = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error("neon request timeout (8s)")), 8_000);
  });
  return Promise.race([call, deadline]);
}

/** Query Neon directly (Postgres SQL, `$1` placeholders) with row revival. */
export async function neonQuery<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ensureFailoverEnv();
  const rows = await neonExec(sql, params);
  return rows.map((r) => revive(r)) as T[];
}

/* -------------------------------------------------- SQLite → Postgres SQL */

function intervalUnit(unit: string): string {
  const u = unit.toLowerCase();
  const map: Record<string, string> = {
    minutes: "minute", minute: "minute",
    hours: "hour", hour: "hour",
    days: "day", day: "day",
    months: "month", month: "month",
    years: "year", year: "year",
  };
  return map[u] ?? "day";
}

const TS = `to_char((now() at time zone 'utc'),'YYYY-MM-DD HH24:MI:SS')`;

/** Translate the SQLite-isms this codebase actually uses in SQL. */
export function translateSqlForNeon(input: string): string {
  let s = input;

  // datetime('now', '+' || ?5 || ' days')  — parametric interval
  s = s.replace(
    /datetime\(\s*'now'\s*,\s*'\s*([+\-])\s*'\s*\|\|\s*\?\s*\|\|\s*'\s*(minutes|hours|days|months|years)\s*'\s*\)/gi,
    (_m, sign: string, unit: string) =>
      `to_char((now() ${sign} (?::int * interval '1 ${intervalUnit(unit)}')) at time zone 'utc','YYYY-MM-DD HH24:MI:SS')`,
  );
  // datetime('now', '+30 minutes')  — fixed interval
  s = s.replace(
    /datetime\(\s*'now'\s*,\s*'\s*([+\-])\s*(\d+)\s*(minutes|hours|days|months|years)\s*'\s*\)/gi,
    (_m, sign: string, n: string, unit: string) =>
      `to_char((now() ${sign} interval '${n} ${intervalUnit(unit)}') at time zone 'utc','YYYY-MM-DD HH24:MI:SS')`,
  );
  // datetime('now') / date('now')
  s = s.replace(/datetime\(\s*'now'\s*\)/gi, TS);
  s = s.replace(/date\(\s*'now'\s*\)/gi, `to_char((now() at time zone 'utc'),'YYYY-MM-DD')`);

  // CURRENT_DATE (and its SQLite arithmetic) is a Postgres `date`, which
  // cannot be compared to our text columns — emit the same text format.
  s = s.replace(/CURRENT_DATE\s*-\s*(\d+)/gi, "to_char((now() at time zone 'utc') - interval '$1 day','YYYY-MM-DD')");
  s = s.replace(/CURRENT_DATE\s*\+\s*(\d+)/gi, "to_char((now() at time zone 'utc') + interval '$1 day','YYYY-MM-DD')");
  s = s.replace(/CURRENT_DATE/gi, "to_char((now() at time zone 'utc'),'YYYY-MM-DD')");
  s = s.replace(/CURRENT_TIMESTAMP/gi, TS);

  // Postgres ON CONFLICT DO UPDATE cannot read an unqualified column that
  // also exists on EXCLUDED — table-qualify the self-increment.
  s = s.replace(/DO UPDATE SET hits = hits \+ 1/g, "DO UPDATE SET hits = rate_limits.hits + 1");

  // Postgres cannot infer the type of a parameter used only in an IS NULL
  // test (`CASE WHEN ?3 IS NULL …`), and numbered placeholders may be
  // renumbered by the driver — so cast every `? IS [NOT] NULL` explicitly.
  s = s.replace(/\?\s+IS\s+NOT\s+NULL/gi, "?::text IS NOT NULL");
  s = s.replace(/\?\s+IS\s+NULL/gi, "?::text IS NULL");

  s = translateStrftime(s);
  return s;
}

const STRFTIME_FMTS: Record<string, string> = {
  "%Y-%m-%d": "YYYY-MM-DD",
  "%H:%M": "HH24:MI",
  "%Y": "YYYY",
  "%m": "MM",
  "%d": "DD",
  "%H": "HH24",
  "%M": "MI",
  "%S": "SS",
};

/** strftime('…', expr) → to_char/epoch extraction. Best-effort, paren-aware. */
function translateStrftime(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const hit = s.indexOf("strftime(", i);
    if (hit === -1) {
      out += s.slice(i);
      break;
    }
    out += s.slice(i, hit);

    // Parse the arguments with balanced parens + string-literal awareness.
    let j = hit + "strftime(".length;
    const args: string[] = [];
    let depth = 1;
    let cur = "";
    while (j < s.length && depth > 0) {
      const ch = s[j];
      if (ch === "'") {
        let k = j + 1;
        while (k < s.length && s[k] !== "'") k++;
        cur += s.slice(j, k + 1);
        j = k + 1;
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) break;
      } else if (ch === "," && depth === 1) {
        args.push(cur.trim());
        cur = "";
        j++;
        continue;
      }
      cur += ch;
      j++;
    }
    j++; // consume ')'
    args.push(cur.trim());

    const fmt = args[0]?.replace(/^'|'$/g, "");
    const inner = args.slice(1).join(", ");
    const pgFmt = fmt ? STRFTIME_FMTS[fmt] : undefined;
    if (fmt === "%s" && args.length >= 2) {
      out += `extract(epoch from (${inner})::timestamp)::bigint`;
    } else if (pgFmt && args.length >= 2) {
      out += `to_char((${inner})::timestamp, '${pgFmt}')`;
    } else {
      out += s.slice(hit, j); // unknown format — left verbatim, caller swallows
    }
    i = j;
  }
  return out;
}

/** Rewrite anonymous `?` (string/comment-aware) into `$1, $2 …`. */
export function toDollarPlaceholders(sql: string): string {
  let out = "";
  let i = 0;
  const n = sql.length;
  let count = 0;
  while (i < n) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") {
      const e = sql.indexOf("\n", i);
      const stop = e === -1 ? n : e;
      out += sql.slice(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      const e = sql.indexOf("*/", i + 2);
      const stop = e === -1 ? n : e + 2;
      out += sql.slice(i, stop);
      i = stop;
      continue;
    }
    if (c === "'" || c === '"') {
      const quote = c;
      let j = i + 1;
      while (j < n) {
        if (sql[j] === quote) {
          if (sql[j + 1] === quote) {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      out += sql.slice(i, j);
      i = j;
      continue;
    }
    if (c === "?") {
      count += 1;
      out += `$${count}`;
      i += 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/**
 * Full preparation for Neon. `sql` arrives from db.ts already normalised
 * (anonymous `?`, params ordered positionally) so a single pass suffices.
 */
function prepareForNeon(sql: string, params: unknown[]): { sql: string; params: unknown[] } {
  // booleans → 1/0, Dates → SQLite text form, objects → JSON, exactly as
  // the D1 binding layer does — Postgres must see the same value shapes.
  return { sql: toDollarPlaceholders(translateSqlForNeon(sql)), params: normalizeParams(params) };
}

/* ------------------------------------------------- store pinning (tx safety) */

/**
 * While an outage is on, ALL writes in this isolate go straight to the
 * mirror — not just the ones that happened to fail. D1's quota enforcement
 * is intermittent near the boundary, and a write that lands in D1 while its
 * parent row lives in Neon is a FOREIGN KEY failure (lost answers, lost
 * strokes). Pinning the whole isolate to one store for the outage removes
 * mixed-store writes entirely; the pin expires after 10 minutes without a
 * quota failure, so D1 is re-tried and the app self-heals within minutes
 * of a real recovery (syncback then lands the buffer via the lazy trigger).
 */
export function writesPinnedToNeon(): boolean {
  return isNeonConfigured() && !syncbackMode && (isWriteForced() || Date.now() < writePinUntil);
}

/** Write straight to Neon (pinned — no D1 attempt). */
export async function runOnNeon(sql: string, params: unknown[]): Promise<{ changes: number }> {
  try {
    const prepared = prepareForNeon(sql, params);
    let finalSql = prepared.sql;
    if (!/\bRETURNING\b/i.test(finalSql) && isWriteStatement(finalSql)) {
      finalSql += " RETURNING 1";
    }
    const rows = await neonExec(finalSql, prepared.params);
    pendingWrites += 1;
    return { changes: rows.length };
  } catch (err) {
    console.error(`[failover] pinned neon write failed: ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}

/** Read/write straight from Neon (pinned continuation of a transaction). */
export async function readOnNeon(sql: string, params: unknown[]): Promise<QueryResultRow[]> {
  const prepared = prepareForNeon(sql, params);
  const rows = await neonExec(prepared.sql, prepared.params);
  if (isWriteStatement(prepared.sql)) pendingWrites += 1;
  return rows.map((r) => revive(r));
}

/* ------------------------------------------------------- failover writes */

/**
 * A D1 write failed. If it is the quota error (or the drill is on), run the
 * statement on Neon. Anything else rethrows the original error so real
 * failures stay loud — this is a quota shield, not an error blanket.
 */
export async function runFailed(sql: string, params: unknown[], originalError: unknown): Promise<{ changes: number }> {
  if (!isNeonConfigured() || syncbackMode) throw originalError;
  if (!isWriteForced() && !isD1QuotaError(originalError)) {
    // D1 accepted the connection but rejected the row. During an active
    // failover window a FOREIGN KEY miss almost always means the parent row
    // lives in the mirror (created mid-outage) — write to Neon instead of
    // failing the request. Outside a window it is a genuine bug: rethrow.
    const isFk = /FOREIGN KEY constraint/i.test(
      originalError instanceof Error ? originalError.message : String(originalError),
    );
    if (!(isFk && (await failoverWindowActive()))) throw originalError;
    console.warn("[failover] D1 foreign-key miss during failover window — writing to the mirror");
  }
  markQuotaFailure();
  try {
    const prepared = prepareForNeon(sql, params);
    let finalSql = prepared.sql;
    if (!/\bRETURNING\b/i.test(finalSql) && isWriteStatement(finalSql)) {
      finalSql += " RETURNING 1";
    }
    const rows = await neonExec(finalSql, prepared.params);
    pendingWrites += 1;
    return { changes: rows.length };
  } catch (err) {
    console.error(`[failover] neon write failed: ${err instanceof Error ? err.message : String(err)}`);
    throw originalError;
  }
}

/**
 * A D1 statement failed on the READ quota (reads blocked too). Run it on
 * Neon — the mirror is partial, so this can legitimately return fewer rows
 * than D1 would; that is still better than a 500.
 */
export async function allFailed(sql: string, params: unknown[], originalError: unknown): Promise<QueryResultRow[]> {
  if (!isNeonConfigured() || syncbackMode) throw originalError;
  if (!isWriteForced() && !isD1QuotaError(originalError)) throw originalError;
  markQuotaFailure();
  try {
    const prepared = prepareForNeon(sql, params);
    const rows = await neonExec(prepared.sql, prepared.params);
    if (isWriteStatement(prepared.sql)) {
      pendingWrites += 1;
    }
    return rows.map((r) => revive(r));
  } catch (err) {
    console.error(`[failover] neon read failed: ${err instanceof Error ? err.message : String(err)}`);
    throw originalError;
  }
}

const HOT_TABLES =
  /\b(from|join|into|update|replace\s+into)\s+(users|profiles|sessions|password_reset_tokens|study_rooms|room_participants|room_messages|whiteboard_documents|whiteboard_events|exam_attempts|attempt_answers|question_attempts|rate_limits|communities|community_members|community_posts|post_comments|post_reactions|follows|bookmarks|ai_conversations|ai_messages|ai_insights|ai_practice_sets|ai_practice_questions|study_plans|plan_tasks|study_sessions|reminders|notifications|content_reports|classrooms|lesson_segments|classroom_questions|library_texts)\b/i;

/**
 * A D1 read returned zero rows during a failover window. If the statement
 * touches a mirrored table, the row may live in Neon (created during the
 * outage) — retry there. Returns null to keep D1's empty result.
 */
export async function readIfEmpty(sql: string, params: unknown[]): Promise<QueryResultRow[] | null> {
  // Writes return zero rows by definition — replaying them on Neon is a
  // wasted subrequest (and an accidental double-write for UPDATEs). During
  // a syncback run D1's answer is authoritative: the buffer IS the mirror.
  if (syncbackMode || isWriteStatement(sql)) return null;
  if (!(await failoverWindowActive())) return null;
  if (!HOT_TABLES.test(sql)) return null;
  try {
    const prepared = prepareForNeon(sql, params);
    const rows = await neonExec(prepared.sql, prepared.params);
    return rows.length > 0 ? rows.map((r) => revive(r)) : null;
  } catch {
    return null; // translation or schema mismatch — D1's answer stands
  }
}

/* ------------------------------------------------- cross-store auth lookup */

/**
 * `getUserByToken` joins sessions × users × profiles, which no single store
 * can answer while a session lives in Neon and its user in D1. Compose it:
 * session from Neon (on a D1 miss), then user+profile from D1, then Neon.
 * Returns the same row shape the D1 JOIN produces.
 */
export async function lookupSessionUserRow(tokenHash: string): Promise<QueryResultRow | null> {
  if (!isNeonConfigured()) return null;
  await ensureFailoverEnv();
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await lookupSessionUserRowOnce(tokenHash);
    if (row) return row;
  }
  return null;
}

async function lookupSessionUserRowOnce(tokenHash: string): Promise<QueryResultRow | null> {
  try {
    const sess = await neonExec(
      "SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = $1",
      [tokenHash],
    );
    if (!sess.length) return null;
    const s = revive(sess[0]);
    const expiresAt = s.expires_at instanceof Date ? s.expires_at : new Date(String(s.expires_at) + "Z");
    if (s.revoked_at || expiresAt.getTime() < Date.now()) return null;

    const userId = String(s.user_id);
    const cols = `u.id AS user_id, u.email, u.role, u.status, p.display_name, p.avatar_url, p.onboarded, p.exam_track, p.timezone`;
    const from = `FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ?1`;

    let u = await d1QueryOne<QueryResultRow>(`SELECT ${cols} ${from}`, [userId]);
    if (!u) {
      const nu = await neonQuery<QueryResultRow>(
        `SELECT ${cols.replace(/\?1/g, "$1")} ${from.replace(/\?1/g, "$1")}`,
        [userId],
      );
      u = nu[0] ?? null;
    }
    if (!u || u.status !== "active") {
      console.error("[failover] session lookup: user missing or inactive");
      return null;
    }

    return {
      id: s.id,
      user_id: u.user_id,
      expires_at: expiresAt,
      revoked_at: s.revoked_at ?? null,
      email: u.email,
      role: u.role,
      status: u.status,
      display_name: u.display_name ?? null,
      avatar_url: u.avatar_url ?? null,
      onboarded: u.onboarded ?? false,
      exam_track: u.exam_track ?? null,
      timezone: u.timezone ?? "Africa/Lagos",
    };
  } catch (err) {
    console.error("[failover] session lookup failed:", err instanceof Error ? err.message : String(err));
    return null;
  }
}

/* ------------------------------------------------ room-state coalescing */

/**
 * Participant row for (room, user) buffered in Neon during an outage — the
 * answer to every "is this person a member / may they draw?" check. Synced
 * rows are excluded: by then D1 holds them.
 */
export async function neonMembership(
  roomId: string,
  userId: string,
): Promise<{ role: string; status: string; write_access: string } | null> {
  if (!isNeonConfigured()) return null;
  try {
    const rows = await neonQuery(
      `SELECT role, status, write_access FROM room_participants
        WHERE room_id = $1 AND user_id = $2 AND neon_synced_at IS NULL`,
      [roomId, userId],
    );
    if (!rows.length) return null;
    return {
      role: String(rows[0].role),
      status: String(rows[0].status),
      write_access: String(rows[0].write_access),
    };
  } catch {
    return null;
  }
}

/** Display name for a user whose profile lives in the mirror. */
export async function neonDisplayName(userId: string): Promise<string | null> {
  if (!isNeonConfigured()) return null;
  try {
    const rows = await neonQuery(`SELECT display_name FROM profiles WHERE user_id = $1`, [userId]);
    return rows.length ? String(rows[0].display_name) : null;
  } catch {
    return null;
  }
}

/** A room row buffered in Neon (created during an outage), by id. */
export async function neonRoomById(roomId: string): Promise<QueryResultRow | null> {
  if (!isNeonConfigured()) return null;
  try {
    const rows = await neonQuery(
      `SELECT id, name, owner_id, archived_at, visibility, focused_question_id
         FROM study_rooms WHERE id = $1 AND neon_synced_at IS NULL`,
      [roomId],
    );
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/** A room row buffered in Neon, by join code. */
export async function neonRoomByCode(code: string): Promise<QueryResultRow | null> {
  if (!isNeonConfigured()) return null;
  try {
    const rows = await neonQuery(
      `SELECT id, name FROM study_rooms WHERE upper(code) = upper($1) AND neon_synced_at IS NULL`,
      [code.trim()],
    );
    return rows[0] ?? null;
  } catch {
    return null;
  }
}


export interface NeonRoomExtras {
  participants: Array<{
    user_id: string;
    display_name: string | null;
    avatar_url: string | null;
    role: string;
    write_access: string;
    joined_at: Date;
  }>;
  messages: Array<{
    id: string;
    user_id: string | null;
    display_name: string | null;
    avatar_url: string | null;
    kind: string;
    body: string;
    payload: unknown;
    created_at: Date;
  }>;
  events: Array<{ seq: number; type: string; payload: unknown; actor_id: string | null; created_at: Date }>;
}

/**
 * Unsynced room rows buffered in Neon during an outage — merged into
 * `loadRoomState` so a DO restart (or a fresh page load) still shows the
 * people, chat, and drawings from the outage window. Rows stamped
 * `neon_synced_at` are excluded, so nothing double-replays after syncback.
 */
export async function loadNeonRoomExtras(roomId: string): Promise<NeonRoomExtras | null> {
  if (!(await failoverWindowActive())) return null;
  try {
    const [parts, msgs, evts] = await Promise.all([
      neonQuery(
        `SELECT p.user_id, p.role, p.write_access, p.joined_at
           FROM room_participants p
          WHERE p.room_id = $1 AND p.status = 'active' AND p.neon_synced_at IS NULL`,
        [roomId],
      ),
      neonQuery(
        `SELECT m.id, m.user_id, m.kind, m.body, m.payload, m.created_at
           FROM room_messages m
          WHERE m.room_id = $1 AND m.neon_synced_at IS NULL
          ORDER BY m.created_at ASC LIMIT 60`,
        [roomId],
      ),
      neonQuery(
        `SELECT e.seq, e.type, e.payload, e.actor_id, e.created_at
           FROM whiteboard_events e
          WHERE e.doc_id = (SELECT d.id FROM whiteboard_documents d WHERE d.room_id = $1)
            AND e.neon_synced_at IS NULL
          ORDER BY e.seq ASC`,
        [roomId],
      ),
    ]);
    if (!parts.length && !msgs.length && !evts.length) return null;

    // Display names: D1 profiles first (most users live there), Neon second.
    const ids = [...new Set([...parts, ...msgs].map((r) => String(r.user_id ?? "")).filter(Boolean))];
    const names = new Map<string, { display_name: string | null; avatar_url: string | null }>();
    if (ids.length) {
      const marks = ids.map((_, i) => `?${i + 1}`).join(", ");
      for (const r of await d1Query(
        `SELECT user_id, display_name, avatar_url FROM profiles WHERE user_id IN (${marks})`,
        ids,
      )) {
        names.set(String(r.user_id), {
          display_name: (r.display_name as string | null) ?? null,
          avatar_url: (r.avatar_url as string | null) ?? null,
        });
      }
      const missing = ids.filter((id) => !names.has(id));
      if (missing.length) {
        const nMarks = missing.map((_, i) => `$${i + 1}`).join(", ");
        for (const r of await neonQuery(
          `SELECT user_id, display_name, avatar_url FROM profiles WHERE user_id IN (${nMarks})`,
          missing,
        )) {
          names.set(String(r.user_id), {
            display_name: (r.display_name as string | null) ?? null,
            avatar_url: (r.avatar_url as string | null) ?? null,
          });
        }
      }
    }
    const nameOf = (id: string | null) => (id ? names.get(id) ?? { display_name: null, avatar_url: null } : { display_name: null, avatar_url: null });

    return {
      participants: parts.map((p) => ({
        user_id: String(p.user_id),
        display_name: nameOf(String(p.user_id ?? "")).display_name,
        avatar_url: nameOf(String(p.user_id ?? "")).avatar_url,
        role: String(p.role),
        write_access: String(p.write_access),
        joined_at: p.joined_at instanceof Date ? p.joined_at : new Date(),
      })),
      messages: msgs.map((m) => {
        const n = nameOf(m.user_id ? String(m.user_id) : null);
        return {
          id: String(m.id),
          user_id: (m.user_id as string | null) ?? null,
          display_name: n.display_name,
          avatar_url: n.avatar_url,
          kind: String(m.kind),
          body: String(m.body ?? ""),
          payload: m.payload,
          created_at: m.created_at instanceof Date ? m.created_at : new Date(),
        };
      }),
      events: evts.map((e) => ({
        seq: Number(e.seq),
        type: String(e.type),
        payload: e.payload,
        actor_id: (e.actor_id as string | null) ?? null,
        created_at: e.created_at instanceof Date ? e.created_at : new Date(),
      })),
    };
  } catch {
    return null;
  }
}
