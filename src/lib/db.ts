/**
 * SQLite access layer — one dialect (SQLite) across every environment.
 *
 *  - Production on Cloudflare: the **D1** binding (`env.DB`).
 *  - Local dev, scripts and the realtime server: **better-sqlite3** (same engine,
 *    same SQL), pointed at a file so `next dev` keeps working without wrangler.
 *
 * JSON columns are parsed on read, so callers keep receiving real objects and
 * arrays exactly as they did when the backend was Postgres.
 */
import type { Database as BetterSqlite, Statement } from "better-sqlite3";

/** Kept for call-site type compatibility with the previous pg-based layer. */
export type QueryResultRow = Record<string, unknown>;

/** Columns stored as JSON text that must be parsed back into values. */
const JSON_COLUMNS = new Set([
  "goals",
  "subjects",
  "metadata",
  "settings",
  "payload",
  "data",
  "exam_ids",
  "subject_ids",
]);

/* ------------------------------------------------------------------ driver */

interface Driver {
  all(sql: string, params: unknown[]): Promise<QueryResultRow[]>;
  run(sql: string, params: unknown[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

let driver: Driver | null = null;

/** D1 only accepts string/number/array-buffer/null — normalise everything. */
function normalizeParams(params: unknown[]): unknown[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    // Dates must be stored as `YYYY-MM-DD HH:MM:SS` UTC so lexicographic
    // comparison against datetime('now') behaves like a real timestamp.
    if (p instanceof Date) return p.toISOString().slice(0, 19).replace("T", " ");
    // arrays / objects go into TEXT columns as JSON (tags, goals, subjects …)
    if (typeof p === "object") return JSON.stringify(p);
    return p;
  });
}

/** Columns declared BOOLEAN in the schema (SQLite stores them as 0/1). */
const BOOLEAN_COLUMNS = new Set([
  "onboarded",
  "email_verified",
  "is_active",
  "is_correct",
  "is_compulsory",
  "is_pinned",
  "pinned",
  "require_approval",
]);

const DATETIME_RE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * Restore the value shapes the old Postgres driver produced:
 *   jsonb      -> object/array
 *   timestamptz -> Date   (SQLite stores `YYYY-MM-DD HH:MM:SS` in UTC)
 *   boolean    -> true/false
 * DATE columns (`start_date`, `scheduled_date` …) intentionally stay strings.
 */
export function revive(row: QueryResultRow): QueryResultRow {
  for (const key of Object.keys(row)) {
    const v = row[key];

    if (JSON_COLUMNS.has(key) && typeof v === "string") {
      const t = v.trim();
      if (t && (t[0] === "{" || t[0] === "[")) {
        try {
          row[key] = JSON.parse(t);
          continue;
        } catch {
          /* not JSON after all — fall through */
        }
      }
    }

    if (typeof v === "string" && (key.endsWith("_at") || key.endsWith("_until"))) {
      const m = DATETIME_RE.exec(v.trim());
      if (m) {
        // normalise to ISO-8601 UTC so JS parses it as UTC, not local time
        row[key] = new Date(`${m[1]}T${m[2]}${m[3] ?? "Z"}`);
        continue;
      }
    }

    if ((BOOLEAN_COLUMNS.has(key) || key.startsWith("is_")) && (v === 0 || v === 1)) {
      row[key] = v === 1;
    }
  }
  return row;
}

/* ------------------------------------------------------- local (better-sqlite3) */

let local: BetterSqlite | null = null;
const stmtCache = new Map<string, Statement>();

async function getLocal(): Promise<BetterSqlite> {
  if (local) return local;
  const [{ default: Database }, path] = await Promise.all([
    import("better-sqlite3"),
    import("node:path"),
  ]);
  const file = process.env.SQLITE_PATH || path.join(process.cwd(), "studyforge.db");
  const db = new Database(file) as unknown as BetterSqlite & {
    pragma(s: string): unknown;
  };
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  local = db;
  return db;
}

async function prepare(sql: string): Promise<Statement> {
  let s = stmtCache.get(sql);
  if (!s) {
    s = (await getLocal()).prepare(sql);
    stmtCache.set(sql, s);
  }
  return s;
}

const localDriver: Driver = {
  async all(sql, params) {
    const stmt = await prepare(sql);
    const args = normalizeParams(params) as never[];
    // better-sqlite3 throws on .all() for statements that produce no rows —
    // `query()` is also used for INSERT/UPDATE, so branch on `reader`.
    if (!stmt.reader) {
      stmt.run(...args);
      return [];
    }
    return stmt.all(...args).map((r) => revive(r as QueryResultRow));
  },
  async run(sql, params) {
    const stmt = await prepare(sql);
    const info = stmt.run(...(normalizeParams(params) as never[]));
    return { changes: Number(info.changes) };
  },
  async exec(sql) {
    (await getLocal()).exec(sql);
  },
  async close() {
    stmtCache.clear();
    local?.close();
    local = null;
  },
};

/* ------------------------------------------------------------ cloudflare (D1) */

interface D1PreparedStatement {
  bind(...v: unknown[]): {
    all(): Promise<{ results: QueryResultRow[] }>;
    run(): Promise<{ meta?: { changes?: number } }>;
  };
}
interface D1Database {
  prepare(sql: string): D1PreparedStatement;
  exec(sql: string): Promise<unknown>;
}

/**
 * The D1 binding only exists inside the Workers runtime. `getCloudflareContext()`
 * throws during local `next dev`, which is exactly how we fall back to the
 * file-backed better-sqlite3 driver.
 */
/**
 * A Durable Object (and any other Worker entrypoint) does not run inside an
 * OpenNext request scope, so `getCloudflareContext()` is unavailable there.
 * Binding the env explicitly lets that entrypoint hand us its own `DB` —
 * and the same env carries `NEON_URL` for the quota failover layer.
 */
let boundD1: D1Database | null = null;
let boundEnv: Record<string, unknown> | null = null;

export function bindRuntimeEnv(env: ({ DB?: unknown } & Record<string, unknown>) | undefined | null): void {
  boundD1 = (env?.DB as D1Database | undefined | null) ?? null;
  boundEnv = (env as Record<string, unknown> | undefined | null) ?? null;
}

/** The env most recently bound by a Worker entrypoint (DO / scheduled). */
export function getBoundEnv(): Record<string, unknown> | null {
  return boundEnv;
}

async function getD1(): Promise<D1Database | null> {
  if (boundD1) return boundD1;
  try {
    const mod = (await import("@opennextjs/cloudflare")) as {
      getCloudflareContext?: () => { env?: { DB?: D1Database } };
    };
    return mod?.getCloudflareContext?.()?.env?.DB ?? null;
  } catch {
    return null;
  }
}

function d1Driver(db: D1Database): Driver {
  return {
    async all(sql, params) {
      const bound = normalizeParams(params) as never[];
      const { allFailed, readIfEmpty, noteD1WriteSuccess, isPinnedToNeon, readOnNeon } = await import("./failover");
      // Pinned continuation: a write in this operation already failed over,
      // so the rest of its statements (updates + inserts) must follow it.
      if (isPinnedToNeon() && /^\s*(insert|update|delete|replace)\b/i.test(sql)) {
        return readOnNeon(sql, params);
      }
      let rows: QueryResultRow[];
      try {
        const res = await db.prepare(sql).bind(...bound).all();
        rows = (res.results ?? []).map(revive);
      } catch (err) {
        // Read quota exhausted (or the drill is on): serve what Neon has.
        return allFailed(sql, params, err);
      }
      if (rows.length === 0) {
        // A mirrored row may live in Neon (written during an outage).
        const extra = await readIfEmpty(sql, params);
        if (extra) return extra;
      }
      if (/^\s*(insert|update|delete)\b/i.test(sql)) {
        noteD1WriteSuccess();
      }
      return rows;
    },
    async run(sql, params) {
      const bound = normalizeParams(params) as never[];
      const { runFailed, noteD1WriteSuccess, isWriteForced, isPinnedToNeon, runOnNeon } = await import("./failover");
      if (/^\s*(insert|update|delete|replace)\b/i.test(sql)) {
        // Pinned continuation of a failed-over operation.
        if (isPinnedToNeon()) return runOnNeon(sql, params);
        // Drill mode: pretend D1 is quota-blocked so writes exercise Neon.
        if (isWriteForced()) return runFailed(sql, params, new Error("failover drill forced"));
      }
      let res: { meta?: { changes?: number } };
      try {
        res = await db.prepare(sql).bind(...bound).run();
      } catch (err) {
        // Write quota exhausted: buffer the write in Neon, or surface err.
        return runFailed(sql, params, err);
      }
      noteD1WriteSuccess();
      return { changes: res.meta?.changes ?? 0 };
    },
    async exec(sql) {
      await db.exec(sql);
    },
    async close() {
      /* D1 has no handle to release */
    },
  };
}

/**
 * Rewrite `?1, ?2 …` placeholders into plain `?` in order of appearance and
 * reorder the parameter array to match.
 *
 * SQLite's numbered parameters are legal SQL, but better-sqlite3 only binds
 * anonymous `?` positionally (and D1's `.bind()` is positional too), so every
 * statement is normalised at the driver boundary rather than at 300 call sites.
 */
function rewritePlaceholders(sql: string, params: unknown[]): [string, unknown[]] {
  let out = "";
  const order: number[] = [];
  let i = 0;
  const n = sql.length;

  while (i < n) {
    const c = sql[i];

    // line comment
    if (c === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? n : end;
      out += sql.slice(i, stop);
      i = stop;
      continue;
    }
    // block comment
    if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      out += sql.slice(i, stop);
      i = stop;
      continue;
    }
    // string literal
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
    // placeholder
    if (c === "?") {
      let j = i + 1;
      let digits = "";
      while (j < n && sql[j] >= "0" && sql[j] <= "9") {
        digits += sql[j];
        j += 1;
      }
      out += "?";
      order.push(digits === "" ? order.length + 1 : Number(digits));
      i = j;
      continue;
    }

    out += c;
    i += 1;
  }

  if (order.length === 0) return [sql, params];
  const reordered = order.map((idx) => (idx - 1 < params.length ? params[idx - 1] : null));
  return [out, reordered];
}

async function getDriver(): Promise<Driver> {
  if (driver) return driver;
  const d1 = await getD1();
  driver = d1 ? d1Driver(d1) : localDriver;
  return driver;
}

/* ------------------------------------------------------------------ public */

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const d = await getDriver();
  const [sql, ordered] = rewritePlaceholders(text, params);
  return (await d.all(sql, ordered)) as T[];
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/** Execute a statement that returns no rows (INSERT/UPDATE/DELETE). */
export async function execute(text: string, params: unknown[] = []): Promise<{ changes: number }> {
  const d = await getDriver();
  const [sql, ordered] = rewritePlaceholders(text, params);
  return d.run(sql, ordered);
}

export interface Tx {
  query: <R extends QueryResultRow>(text: string, params?: unknown[]) => Promise<{ rows: R[] }>;
}

/** FIFO mutex — keeps BEGIN..COMMIT exclusive on the shared local connection. */
class Mutex {
  private locked = false;
  private queue: Array<() => void> = [];

  async acquire(): Promise<void> {
    if (!this.locked) {
      this.locked = true;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
  }

  release(): void {
    const next = this.queue.shift();
    if (next) next(); // hand ownership straight to the next waiter (stays locked)
    else this.locked = false;
  }
}

const txMutex = new Mutex();

/**
 * Run several statements as one unit.
 *
 * Locally this is a real SQLite transaction serialised behind a mutex. D1 has
 * no interactive transactions, so there the statements simply run in order —
 * every write in this codebase is either guarded by a WHERE clause or
 * idempotent, so the window is acceptable for launch.
 */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const d = await getDriver();
  const isLocal = d === localDriver;

  const tx: Tx = {
    query: async <R extends QueryResultRow>(text: string, params: unknown[] = []) => {
      const [sql, ordered] = rewritePlaceholders(text, params);
      return { rows: (await d.all(sql, ordered)) as R[] };
    },
  };

  if (!isLocal) return fn(tx);

  await txMutex.acquire();
  const db = await getLocal();
  db.exec("BEGIN");
  try {
    const result = await fn(tx);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already rolled back */
    }
    throw err;
  } finally {
    txMutex.release();
  }
}

export async function closePool(): Promise<void> {
  if (driver) {
    await driver.close();
    driver = null;
    stmtCache.clear();
    local = null;
  }
}

/** Lightweight health probe used by the realtime server. */
export async function pingDb(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const t0 = Date.now();
  try {
    await query("SELECT 1 AS ok");
    return { ok: true, latencyMs: Date.now() - t0 };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - t0, error: err instanceof Error ? err.message : "unknown" };
  }
}
