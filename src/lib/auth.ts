/**
 * Authentication & sessions.
 * - Passwords: scrypt (node:crypto) — no native deps, memory-hard.
 * - Sessions: random 256-bit token, only its SHA-256 hash is stored.
 * - Cookies: httpOnly, SameSite=Lax, Secure in production.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { query, queryOne } from "./db";
import { lookupSessionUserRow } from "./failover";
import { env, isProd } from "./env";

// node:crypto's scrypt has overloads that break promisify's inference
const scrypt = (password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number; maxmem: number }) =>
  new Promise<Buffer>((resolve, reject) => {
    scryptCb(password, salt, keylen, options, (err, derived) =>
      err ? reject(err) : resolve(derived as Buffer),
    );
  });

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
export const SESSION_COOKIE = "sf_session";

export type AuthUser = {
  id: string;
  email: string;
  role: "student" | "moderator" | "admin";
  displayName: string;
  avatarUrl: string | null;
  onboarded: boolean;
  examTrack: string | null;
  timezone: string;
};

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const parts = stored.split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const [, n, r, p, saltB64, hashB64] = parts;
    const salt = Buffer.from(saltB64, "base64");
    const expected = Buffer.from(hashB64, "base64");
    const derived = await scrypt(password, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024,
    });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(
  userId: string,
  meta: { userAgent?: string | null; ip?: string | null } = {},
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const ttlDays = env().SESSION_TTL_DAYS;
  await query(
    `INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at)
     VALUES (?1, ?2, ?3, ?4, datetime('now', '+' || ?5 || ' days'))`,
    [userId, hashToken(token), meta.userAgent?.slice(0, 400) ?? null, meta.ip ?? null, String(ttlDays)],
  );
  return token;
}

export async function revokeSession(token: string): Promise<void> {
  await query(
    `UPDATE sessions SET revoked_at = datetime('now') WHERE token_hash = ?1 AND revoked_at IS NULL`,
    [hashToken(token)],
  );
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await query(
    `UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?1 AND revoked_at IS NULL`,
    [userId],
  );
}

type SessionRow = {
  id: string;
  user_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  email: string;
  role: AuthUser["role"];
  status: string;
  display_name: string;
  avatar_url: string | null;
  onboarded: boolean;
  exam_track: string | null;
  timezone: string;
};

export async function getUserByToken(token: string): Promise<AuthUser | null> {
  if (!token) return null;
  const tokenHash = hashToken(token);
  // D1 first. If the session was created during a D1 quota outage it lives
  // only in the Neon mirror until syncback lands — compose it from there.
  const row =
    (await queryOne<SessionRow>(
      `SELECT s.id, s.user_id, s.expires_at, s.revoked_at,
              u.email, u.role, u.status,
              p.display_name, p.avatar_url, p.onboarded, p.exam_track, p.timezone
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN profiles p ON p.user_id = u.id
        WHERE s.token_hash = ?1`,
      [tokenHash],
    )) ?? ((await lookupSessionUserRow(tokenHash)) as unknown as SessionRow | null);
  if (!row) return null;
  if (row.revoked_at || row.expires_at.getTime() < Date.now()) return null;
  if (row.status !== "active") return null;

  // Opportunistic touch (throttled) so idle sessions don't churn writes
  void query(`UPDATE sessions SET last_seen_at = datetime('now') WHERE id = ?1 AND last_seen_at < datetime('now') - interval '5 minutes'`, [row.id]).catch(() => {});

  return {
    id: row.user_id,
    email: row.email,
    role: row.role,
    displayName: row.display_name ?? row.email.split("@")[0],
    avatarUrl: row.avatar_url,
    onboarded: row.onboarded ?? false,
    examTrack: row.exam_track,
    timezone: row.timezone ?? "Africa/Lagos",
  };
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd(),
    path: "/",
    maxAge: env().SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function readSessionToken(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value;
}

/** Cached per-request user resolution for server components. */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const token = await readSessionToken();
  if (!token) return null;
  return getUserByToken(token);
});

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) {
    const { redirect } = await import("next/navigation");
    const pathname = (await headers()).get("x-pathname") ?? "/dashboard";
    redirect(`/login?next=${encodeURIComponent(pathname)}`);
    throw new Error("unreachable: redirect() should not return");
  }
  return user;
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}
