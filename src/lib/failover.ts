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
import { query as d1Query, queryOne as d1QueryOne, revive, getBoundEnv, type QueryResultRow } from "./db";

/* ------------------------------------------------------------------- env */

const PLACEHOLDER_RE = /^YOUR_[A-Z0-9_]+$/;

function envValue(key: string): string | undefined {
  const bound = getBoundEnv()?.[key];
  if (typeof bound === "string" && bound) return bound;
  // Node (scripts, `next dev`) has no bound env — fall back to process.env.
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

function markQuotaFailure(): void {
  lastQuotaFailure = Date.now();
  // After an outage ends, sessions/users/messages created during it still
  // live only in Neon until syncback lands. Keep coalescing lookups for a
  // generous window so nobody is logged out or invisible in that gap.
  missRetryUntil = Date.now() + 26 * 3600_000;
}

/**
 * True while reads that miss in D1 should also look in Neon for rows
 * buffered during a quota outage. Cheap gate: only after an outage has
 * actually been observed in this isolate (or the drill is on).
 */
export function failoverWindowActive(): boolean {
  if (isWriteForced()) return true;
  return isNeonConfigured() && Date.now() < missRetryUntil;
}

let syncInFlight = false;
let lastLazySync = 0;

/** Called by db.ts whenever a D1 write succeeds — recovery detection. */
export function noteD1WriteSuccess(): void {
  if (pendingWrites <= 0 || lastQuotaFailure === 0) return;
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

/** Zero the isolate's pending counter after a successful syncback. */
export function clearPendingWrites(): void {
  pendingWrites = 0;
  lastQuotaFailure = 0;
}

export function isSyncInFlight(): boolean {
  return syncInFlight;
}

/* ----------------------------------------------------- neon driver (HTTP) */

type NeonSql = (query: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
let sqlFn: NeonSql | null = null;

async function neonExec(sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  const url = neonUrl();
  if (!url) throw new Error("Neon failover is not configured");
  if (!sqlFn) {
    const mod = (await import("@neondatabase/serverless")) as unknown as { neon: (u: string) => NeonSql };
    sqlFn = mod.neon(url);
  }
  return sqlFn(sql, params);
}

/** Query Neon directly (Postgres SQL, `$1` placeholders) with row revival. */
export async function neonQuery<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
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
  return { sql: toDollarPlaceholders(translateSqlForNeon(sql)), params };
}

/* ------------------------------------------------------- failover writes */

/**
 * A D1 write failed. If it is the quota error (or the drill is on), run the
 * statement on Neon. Anything else rethrows the original error so real
 * failures stay loud — this is a quota shield, not an error blanket.
 */
export async function runFailed(sql: string, params: unknown[], originalError: unknown): Promise<{ changes: number }> {
  if (!isNeonConfigured()) throw originalError;
  if (!isWriteForced() && !isD1QuotaError(originalError)) throw originalError;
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
  if (!isNeonConfigured()) throw originalError;
  if (!isWriteForced() && !isD1QuotaError(originalError)) throw originalError;
  markQuotaFailure();
  try {
    const prepared = prepareForNeon(sql, params);
    const rows = await neonExec(prepared.sql, prepared.params);
    if (isWriteStatement(prepared.sql)) pendingWrites += 1;
    return rows.map((r) => revive(r));
  } catch (err) {
    console.error(`[failover] neon read failed: ${err instanceof Error ? err.message : String(err)}`);
    throw originalError;
  }
}

const HOT_TABLES =
  /\b(from|join|into|update|replace\s+into)\s+(users|profiles|sessions|password_reset_tokens|room_participants|room_messages|whiteboard_documents|whiteboard_events|exam_attempts|attempt_answers|rate_limits)\b/i;

/**
 * A D1 read returned zero rows during a failover window. If the statement
 * touches a mirrored table, the row may live in Neon (created during the
 * outage) — retry there. Returns null to keep D1's empty result.
 */
export async function readIfEmpty(sql: string, params: unknown[]): Promise<QueryResultRow[] | null> {
  if (!failoverWindowActive()) return null;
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
    if (!u || u.status !== "active") return null;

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
  } catch {
    return null;
  }
}

/* ------------------------------------------------ room-state coalescing */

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
  if (!failoverWindowActive()) return null;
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
