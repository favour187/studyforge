/**
 * API helpers: consistent JSON responses, error envelope, validation, rate limiting.
 */
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodSchema } from "zod";

export type ApiError = { error: string; code?: string; details?: unknown };

export function ok<T>(data: T, init?: ResponseInit): NextResponse<T> {
  return NextResponse.json(data, init);
}

export function created<T>(data: T): NextResponse<T> {
  return NextResponse.json(data, { status: 201 });
}

export function fail(
  status: number,
  error: string,
  extra: Partial<ApiError> = {},
): NextResponse<ApiError> {
  return NextResponse.json({ error, ...extra }, { status });
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

/** Wrap a route handler with unified error handling. */
export function handler<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  T extends (req: NextRequest, ctx?: any) => Promise<NextResponse | Response>,
>(fn: T) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (req: NextRequest, ctx?: any): Promise<NextResponse | Response> => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      if (err instanceof HttpError) return fail(err.status, err.message, { code: err.code });
      if (err instanceof ZodError) {
        return fail(400, "Please check the highlighted fields.", {
          code: "validation",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }
      console.error(`[api] ${req.method} ${req.nextUrl.pathname}:`, err);
      return fail(500, "Something went wrong on our end. Please try again.");
    }
  };
}

export async function readJson<T>(req: NextRequest, schema: ZodSchema<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Invalid JSON body.", "bad_json");
  }
  return schema.parse(body);
}

// ---------------------------------------------------------------------------
// Rate limiting — in-memory sliding window (per instance).
// Suitable for single-instance deployments; swap for KV/Durable Object state
// when running multiple isolates (documented in docs/deployment.md).
// ---------------------------------------------------------------------------

type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 20_000;

function prune(now: number) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [k, b] of buckets) {
    if (b.hits.length === 0 || now - b.hits[b.hits.length - 1] > 300_000) buckets.delete(k);
  }
}

/**
 * Local, per-isolate bucket. Cheap and useful for absorbing a burst inside a
 * single Worker, but it cannot see other isolates — hence `rateLimit`.
 */
function localRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  prune(now);
  const bucketKey = `${key}`;
  let bucket = buckets.get(bucketKey);
  if (!bucket) {
    bucket = { hits: [] };
    buckets.set(bucketKey, bucket);
  }
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  if (bucket.hits.length >= limit) return false;
  bucket.hits.push(now);
  return true;
}

export function rateLimitResponse(retryAfterMs = 60_000): NextResponse {
  return NextResponse.json(
    { error: "Too many requests. Please slow down and try again shortly.", code: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } },
  );
}

/**
 * Global rate limit.
 *
 * Runs the cheap local bucket first, then records the hit in D1 so every
 * Worker isolate shares one counter. If the table is unreachable we fail open
 * (availability beats strictness) but still keep the local bucket.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  if (!localRateLimit(key, limit, windowMs)) return false;

  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  const bucket = key.includes(":") ? key.slice(0, key.indexOf(":")) : "global";
  const bucketKey = key.includes(":") ? key.slice(key.indexOf(":") + 1) : key;

  try {
    const { queryOne } = await import("./db");
    const row = await queryOne<{ hits: number }>(
      `INSERT INTO rate_limits (bucket, bucket_key, window_start, hits)
         VALUES (?1, ?2, ?3, 1)
       ON CONFLICT (bucket, bucket_key, window_start)
         DO UPDATE SET hits = hits + 1
       RETURNING hits`,
      [bucket, bucketKey, windowStart],
    );
    // opportunistic cleanup — roughly one sweep every few thousand requests
    if (Math.random() < 0.002) {
      const { execute } = await import("./db");
      await execute(`DELETE FROM rate_limits WHERE window_start < ?1`, [Date.now() - 24 * 60 * 60_000]);
    }
    return (row?.hits ?? 1) <= limit;
  } catch (err) {
    console.error("[rateLimit] global counter unavailable:", err);
    return true;
  }
}

/** Extract a stable client identifier for rate limiting. */
export function clientKey(req: NextRequest, scope = "global"): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || req.headers.get("x-real-ip") || "unknown";
  return `${scope}:${ip}`;
}
