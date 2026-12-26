import { NextRequest } from "next/server";
import { handler, ok, HttpError, clientKey, rateLimit, rateLimitResponse } from "@/lib/api";
import { neonQuery, isNeonConfigured } from "@/lib/failover";

export const runtime = "nodejs";

/**
 * Apply idempotent mirror DDL through the worker's own Neon connection.
 * The NEON_URL secret is write-only, so mirror schema changes that can't
 * wait for a local script run go through here (SF_INTERNAL_TOKEN bearer,
 * same as the other admin routes). Statements must be safe to re-run.
 */
const MIGRATIONS: Record<string, string[]> = {
  // 002: catalog tables (exams, subjects, topics, questions, options,
  // library, classrooms, lessons) — completes the read-failover so a D1
  // quota day cannot take onboarding/public pages down. Load rows with
  // scripts/neon-catalog-mirror.mjs (workspace) after applying.
  "002": ["CREATE TABLE IF NOT EXISTS examinations (   id TEXT PRIMARY KEY,   slug TEXT NOT NULL UNIQUE,   name TEXT NOT NULL,   board TEXT,   description TEXT,   duration_minutes INTEGER NOT NULL DEFAULT 120,   default_question_count INTEGER NOT NULL DEFAULT 50,   passing_score INTEGER NOT NULL DEFAULT 50,   colour TEXT,   icon TEXT,   position INTEGER,   is_active INTEGER NOT NULL DEFAULT 1,   metadata TEXT,   created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS') )", "CREATE TABLE IF NOT EXISTS subjects (   id TEXT PRIMARY KEY,   exam_id TEXT NOT NULL,   slug TEXT,   name TEXT NOT NULL,   code TEXT,   colour TEXT,   position INTEGER,   is_compulsory INTEGER NOT NULL DEFAULT 0,   metadata TEXT,   created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS') )", "CREATE INDEX IF NOT EXISTS idx_subjects_exam ON subjects(exam_id)", "CREATE TABLE IF NOT EXISTS topics (   id TEXT PRIMARY KEY,   subject_id TEXT NOT NULL,   slug TEXT,   name TEXT NOT NULL,   description TEXT,   position INTEGER,   created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS') )", "CREATE INDEX IF NOT EXISTS idx_topics_subject ON topics(subject_id)", "CREATE TABLE IF NOT EXISTS questions (   id TEXT PRIMARY KEY,   exam_id TEXT NOT NULL,   subject_id TEXT NOT NULL,   topic_id TEXT,   type TEXT NOT NULL DEFAULT 'mcq',   stem TEXT NOT NULL,   difficulty TEXT,   explanation TEXT,   hint TEXT,   source TEXT,   year INTEGER,   tags TEXT,   points INTEGER NOT NULL DEFAULT 1,   is_active INTEGER NOT NULL DEFAULT 1,   created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),   updated_at TEXT,   repetition_count INTEGER NOT NULL DEFAULT 0 )", "CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions(subject_id, is_active)", "CREATE INDEX IF NOT EXISTS idx_questions_exam ON questions(exam_id, is_active)", "CREATE TABLE IF NOT EXISTS question_options (   id TEXT PRIMARY KEY,   question_id TEXT NOT NULL,   label TEXT NOT NULL,   text TEXT NOT NULL,   is_correct INTEGER NOT NULL DEFAULT 0,   position INTEGER NOT NULL DEFAULT 0 )", "CREATE INDEX IF NOT EXISTS idx_options_question ON question_options(question_id)", "CREATE TABLE IF NOT EXISTS library_texts (   id TEXT PRIMARY KEY,   slug TEXT NOT NULL UNIQUE,   exam_slug TEXT NOT NULL,   category TEXT NOT NULL,   title TEXT NOT NULL,   author TEXT NOT NULL,   year_from INTEGER NOT NULL,   year_to INTEGER NOT NULL,   summary_md TEXT NOT NULL,   public_domain INTEGER NOT NULL DEFAULT 0,   full_text TEXT,   source_url TEXT,   sort INTEGER NOT NULL DEFAULT 0 )", "CREATE TABLE IF NOT EXISTS classrooms (   id TEXT PRIMARY KEY,   slug TEXT NOT NULL UNIQUE,   title TEXT NOT NULL,   description TEXT NOT NULL,   teacher_name TEXT NOT NULL,   subject TEXT NOT NULL,   exam_slug TEXT NOT NULL,   level TEXT NOT NULL DEFAULT '',   accent TEXT NOT NULL DEFAULT 'Nigerian English',   audio_mode TEXT NOT NULL DEFAULT 'device',   duration_seconds INTEGER NOT NULL DEFAULT 0,   views INTEGER NOT NULL DEFAULT 0,   is_published INTEGER NOT NULL DEFAULT 1,   created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS') )", "CREATE TABLE IF NOT EXISTS lesson_segments (   id TEXT PRIMARY KEY,   classroom_id TEXT NOT NULL,   position INTEGER NOT NULL,   heading TEXT NOT NULL,   speech TEXT NOT NULL,   board TEXT NOT NULL,   audio_url TEXT,   duration_ms INTEGER NOT NULL DEFAULT 60000 )", "CREATE INDEX IF NOT EXISTS idx_lesson_segments_class ON lesson_segments(classroom_id, position)"],
  // 003: AI practice mirror tables (same DDL as migrations/neon/003_ai_practice.sql)
  "003": ["CREATE TABLE IF NOT EXISTS ai_practice_sets (\n  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid(),\n  user_id          TEXT NOT NULL,\n  exam_id          TEXT,\n  subject_id       TEXT,\n  year             INTEGER,\n  total            INTEGER NOT NULL,\n  answered         INTEGER NOT NULL DEFAULT 0,\n  correct          INTEGER NOT NULL DEFAULT 0,\n  status           TEXT NOT NULL DEFAULT 'active',\n  writing_lease    TEXT,\n  writing_attempts INTEGER NOT NULL DEFAULT 0,\n  created_at       TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),\n  neon_synced_at   TIMESTAMPTZ\n)", "CREATE INDEX IF NOT EXISTS ai_practice_sets_user_idx ON ai_practice_sets (user_id, created_at)", "CREATE TABLE IF NOT EXISTS ai_practice_questions (\n  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid(),\n  set_id          TEXT NOT NULL,\n  position        INTEGER NOT NULL,\n  stem            TEXT NOT NULL,\n  options         TEXT NOT NULL DEFAULT '[]',\n  correct_label   TEXT NOT NULL,\n  explanation     TEXT,\n  answered_label  TEXT,\n  is_correct      INTEGER,\n  answered_at     TEXT,\n  created_at      TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),\n  neon_synced_at  TIMESTAMPTZ\n)", "CREATE INDEX IF NOT EXISTS ai_practice_questions_set_idx ON ai_practice_questions (set_id, position)"],
  // 015: mirror drift — columns D1 gained after the Neon schema was cut
  // (profiles.exam_ids/email_notify, notifications.emailed_at). Without
  // these, writes pinned to the mirror during an outage fail outright.
  "015": [
    `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS exam_ids TEXT NOT NULL DEFAULT '[]'`,
    `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email_notify SMALLINT NOT NULL DEFAULT 1`,
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS emailed_at TEXT`,
  ],

  // 014: streaming AI practice sets (lease + attempts on the mirror table).
  "014": [
    `ALTER TABLE ai_practice_sets ADD COLUMN IF NOT EXISTS writing_lease TEXT`,
    `ALTER TABLE ai_practice_sets ADD COLUMN IF NOT EXISTS writing_attempts INTEGER NOT NULL DEFAULT 0`,
  ],
  "011": [
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  last_success_at TEXT
)`,
    `CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id)`,
  ],
  // 012: catalog rows (classrooms, lessons, library) stay D1-only, like
  // examinations/subjects; classroom_questions (user writes) is mirrored —
  // no FKs, matching the mirror's style.
  // 013: live AI classes. The system AI-teacher account hosts class rooms,
  // and ai_classes (scheduler-written catalog) mirrors for safety. No FKs
  // to study_rooms/users — matching the mirror's style.
  "013": [
    `CREATE TABLE IF NOT EXISTS ai_classes (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  subject_id TEXT,
  subject_name TEXT NOT NULL,
  topic TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 20,
  status TEXT NOT NULL DEFAULT 'scheduled',
  notified INTEGER NOT NULL DEFAULT 0,
  script TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  ended_at TEXT
)`,
    `CREATE INDEX IF NOT EXISTS idx_ai_classes_status ON ai_classes(status, starts_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ai_classes_room ON ai_classes(room_id)`,
    `INSERT INTO users (id, email, password_hash, status, role) VALUES ('9f1c2a54-7b0d-5e4f-8a3b-2c6d9e0f1a2b','ai-teacher@studyforge.xyz','!disabled','active','student') ON CONFLICT (id) DO NOTHING`,
    `INSERT INTO profiles (user_id, display_name, onboarded, subjects) VALUES ('9f1c2a54-7b0d-5e4f-8a3b-2c6d9e0f1a2b','AI Teacher',1,'[]') ON CONFLICT (user_id) DO NOTHING`,
  ],
  "012": [
    `CREATE TABLE IF NOT EXISTS classrooms (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  exam_slug TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT 'Nigerian English',
  audio_mode TEXT NOT NULL DEFAULT 'device',
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  is_published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS')
)`,
    `CREATE TABLE IF NOT EXISTS lesson_segments (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  heading TEXT NOT NULL,
  speech TEXT NOT NULL,
  board TEXT NOT NULL,
  audio_url TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 60000,
  UNIQUE (classroom_id, position)
)`,
    `CREATE TABLE IF NOT EXISTS classroom_questions (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS')
)`,
    `CREATE INDEX IF NOT EXISTS idx_classroom_questions ON classroom_questions(classroom_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS library_texts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  exam_slug TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  year_from INTEGER NOT NULL,
  year_to INTEGER NOT NULL,
  summary_md TEXT NOT NULL,
  public_domain INTEGER NOT NULL DEFAULT 0,
  full_text TEXT,
  source_url TEXT,
  sort INTEGER NOT NULL DEFAULT 0
)`,
    `CREATE INDEX IF NOT EXISTS idx_library_exam ON library_texts(exam_slug, sort)`,
  ],
};

export const POST = handler(async (req: NextRequest) => {
  const expected = process.env.SF_INTERNAL_TOKEN?.trim();
  const presented = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!expected || presented !== expected) throw new HttpError(401, "Admin token required.", "forbidden");
  if (!(await rateLimit(clientKey(req, "admin-neon-migrate"), 4, 300_000))) return rateLimitResponse(300_000);
  if (!isNeonConfigured()) return ok({ applied: 0, reason: "neon-not-configured" });

  const body = (await req.json().catch(() => ({}))) as { file?: string };
  const file = body.file ?? "011";
  const statements = MIGRATIONS[file];
  if (!statements) throw new HttpError(400, `Unknown migration '${file}'.`, "bad_request");
  for (const sql of statements) await neonQuery(sql);
  return ok({ applied: statements.length, file });
});
