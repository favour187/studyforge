/**
 * Environment access — single source of truth for server-side config.
 * Never import client components from here.
 */
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1).default("postgresql://postgres:postgres@127.0.0.1:5433/studyforge"),
  AUTH_SECRET: z.string().min(16).default("dev-only-secret-change-me-9f2b71c4a8e64d0f8b1c5a7e3d9f6b2a4c8e0f1d5b7a9c3e6f2a8d4b"),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  AI_PROVIDER: z.enum(["groq", "openai", "local"]).default("groq"),
  GROQ_API_KEY: z.string().optional().default(""),
  GROQ_MODEL: z.string().default("openai/gpt-oss-120b"),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  R2_ACCOUNT_ID: z.string().optional().default(""),
  R2_ACCESS_KEY_ID: z.string().optional().default(""),
  R2_SECRET_ACCESS_KEY: z.string().optional().default(""),
  R2_BUCKET: z.string().default("studyforge-media"),
  R2_PUBLIC_URL: z.string().optional().default(""),
  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  VAPID_PUBLIC_KEY: z.string().optional().default(""),
  VAPID_PRIVATE_KEY: z.string().optional().default(""),
  VAPID_SUBJECT: z.string().default("mailto:support@studyforge.xyz"),
  PORT: z.coerce.number().default(3000),
  REALTIME_PORT: z.coerce.number().default(3001),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

/**
 * Merge Cloudflare Worker bindings/secrets into `process.env`.
 *
 * Locally `process.env` is all there is. In Workers the D1/R2 bindings and
 * encrypted secrets (GROQ_API_KEY …) live on the OpenNext/Cloudflare context;
 * if they are not merged in, `env().GROQ_API_KEY` reads as "" and the tutor
 * silently falls back to the offline provider.
 */
function cfEnvInto(base: Record<string, unknown>): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@opennextjs/cloudflare") as unknown as {
      getCloudflareContext?: () => { env?: Record<string, unknown> };
    };
    const ctxEnv = mod.getCloudflareContext?.()?.env;
    if (!ctxEnv) return;
    for (const [k, v] of Object.entries(ctxEnv)) {
      if (v !== undefined && v !== null) base[k] = v;
    }
  } catch {
    /* not running inside Workers — process.env is the whole story */
  }
}

/** Prime the cache from an async context (call once at the top of a route). */
export async function primeEnv(): Promise<Env> {
  if (cached) return cached;
  const base: Record<string, unknown> = { ...process.env };
  try {
    const mod = (await import("@opennextjs/cloudflare")) as unknown as {
      getCloudflareContext?: () => { env?: Record<string, unknown> };
    };
    const ctxEnv = mod.getCloudflareContext?.()?.env;
    if (ctxEnv) {
      for (const [k, v] of Object.entries(ctxEnv)) {
        if (v !== undefined && v !== null) base[k] = v;
      }
    }
  } catch {
    /* local */
  }
  return finish(base);
}

function finish(base: Record<string, unknown>): Env {
  const parsed = schema.safeParse(base);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration — ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Synchronous accessor — also picks up Worker secrets via the CF context. */
export function env(): Env {
  if (cached) return cached;
  const base: Record<string, unknown> = { ...process.env };
  cfEnvInto(base);
  return finish(base);
}

export function isProd(): boolean {
  return process.env.NODE_ENV === "production";
}
