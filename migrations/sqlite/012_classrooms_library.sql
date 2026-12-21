-- 012: AI Classrooms + Books Library.
-- Classrooms are public, self-paced lessons: a Nigerian-English AI teacher
-- that speaks (recorded audio or the device's voice) and writes on a
-- chalkboard while talking. Anyone can join and learn; signed-in students
-- can ask the teacher questions.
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
  audio_mode TEXT NOT NULL DEFAULT 'device',   -- 'recorded' | 'device'
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  is_published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lesson_segments (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  heading TEXT NOT NULL,
  speech TEXT NOT NULL,
  board TEXT NOT NULL,
  audio_url TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 60000,
  UNIQUE (classroom_id, position)
);

CREATE TABLE IF NOT EXISTS classroom_questions (
  id TEXT PRIMARY KEY,
  classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_classroom_questions ON classroom_questions(classroom_id, created_at);

-- Books library: every prescribed text per exam, with a study guide.
-- Full text only for public-domain works — copyrighted novels get guides,
-- never the book itself.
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
CREATE INDEX IF NOT EXISTS idx_library_exam ON library_texts(exam_slug, sort);
