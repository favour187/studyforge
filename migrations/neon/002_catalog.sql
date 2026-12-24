-- 002: catalog mirror — the read-heavy catalog tables that were D1-only.
--
-- WHY: when D1's free daily row-read quota is exhausted (crawlers + traffic),
-- the failover layer serves reads from Neon — but onboarding, the public
-- past-questions pages and the library only touch CATALOG tables, which the
-- failover schema never had. A quota day therefore 500'd the exact pages new
-- users hit first. This adds those tables (mirror style: no FKs, no CHECKs)
-- so the Neon fallback is complete. Data is loaded by
-- scripts/neon-catalog-mirror.mjs (workspace-only, never committed data).

CREATE TABLE IF NOT EXISTS examinations (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  board TEXT,
  description TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 120,
  default_question_count INTEGER NOT NULL DEFAULT 50,
  passing_score INTEGER NOT NULL DEFAULT 50,
  colour TEXT,
  icon TEXT,
  position INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  metadata TEXT,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS subjects (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL,
  slug TEXT,
  name TEXT NOT NULL,
  code TEXT,
  colour TEXT,
  position INTEGER,
  is_compulsory INTEGER NOT NULL DEFAULT 0,
  metadata TEXT,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS')
);
CREATE INDEX IF NOT EXISTS idx_subjects_exam ON subjects(exam_id);

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  slug TEXT,
  name TEXT NOT NULL,
  description TEXT,
  position INTEGER,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS')
);
CREATE INDEX IF NOT EXISTS idx_topics_subject ON topics(subject_id);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  topic_id TEXT,
  type TEXT NOT NULL DEFAULT 'mcq',
  stem TEXT NOT NULL,
  difficulty TEXT,
  explanation TEXT,
  hint TEXT,
  source TEXT,
  year INTEGER,
  tags TEXT,
  points INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT,
  repetition_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions(subject_id, is_active);
CREATE INDEX IF NOT EXISTS idx_questions_exam ON questions(exam_id, is_active);

CREATE TABLE IF NOT EXISTS question_options (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL,
  label TEXT NOT NULL,
  text TEXT NOT NULL,
  is_correct INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_options_question ON question_options(question_id);

CREATE TABLE IF NOT EXISTS library_texts (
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
);

CREATE TABLE IF NOT EXISTS classrooms (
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
);

CREATE TABLE IF NOT EXISTS lesson_segments (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  heading TEXT NOT NULL,
  speech TEXT NOT NULL,
  board TEXT NOT NULL,
  audio_url TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 60000
);
CREATE INDEX IF NOT EXISTS idx_lesson_segments_class ON lesson_segments(classroom_id, position);
