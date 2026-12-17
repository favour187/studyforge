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
  GROQ_MODEL: z.string().default("llama-3.3-70b-versatile"),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  R2_ACCOUNT_ID: z.string().optional().default(""),
  R2_ACCESS_KEY_ID: z.string().optional().default(""),
  R2_SECRET_ACCESS_KEY: z.string().optional().default(""),
  R2_BUCKET: z.string().default("studyforge-media"),
  R2_PUBLIC_URL: z.string().optional().default(""),
  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  PORT: z.coerce.number().default(3000),
  REALTIME_PORT: z.coerce.number().default(3001),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration — ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function isProd(): boolean {
  return process.env.NODE_ENV === "production";
}
