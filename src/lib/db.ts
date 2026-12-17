/**
 * PostgreSQL connection pool.
 * - One pool per process (dev server, realtime server, scripts).
 * - Prepared statement caching via `pg`.
 * - Small, bounded pool: students on low-end devices => few concurrent heavy queries.
 */
import { Pool, types, type QueryResultRow } from "pg";
import { env } from "./env";

// Return BIGINT/NUMERIC as JS numbers where safe (numeric columns like score_percent)
types.setTypeParser(types.builtins.INT8, (v) => Number(v));
types.setTypeParser(types.builtins.NUMERIC, (v) => parseFloat(v));

let pool: Pool | null = null;

export function getPool(): Pool {
  if (pool) return pool;
  pool = new Pool({
    connectionString: env().DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    // Keep statements prepared; Postgres handles plan caching per connection
    statement_timeout: 20_000,
  });
  pool.on("error", (err) => {
    // Never crash the process on idle client errors (db restarts, network blips)
    console.error("[db] idle client error:", err.message);
  });
  return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await getPool().query<T>(text, params as never[]);
  return res.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/** Run a function inside a transaction; rolls back on any throw. */
export async function withTransaction<T>(
  fn: (client: { query: <R extends QueryResultRow>(text: string, params?: unknown[]) => Promise<{ rows: R[] }> }) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client as never);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* connection already broken */
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

/** Lightweight health probe used by /api/health. */
export async function pingDb(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const t0 = Date.now();
  try {
    await query("SELECT 1");
    return { ok: true, latencyMs: Date.now() - t0 };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - t0, error: err instanceof Error ? err.message : "unknown" };
  }
}
