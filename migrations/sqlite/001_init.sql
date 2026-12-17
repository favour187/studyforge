-- StudyForge — initial schema
-- Collaborative exam preparation & learning platform

-- ============================================================
-- ENUM / DOMAIN HELPERS
-- ============================================================

CREATE TABLE users (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  email           TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','moderator','admin')),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  email_verified  INTEGER NOT NULL DEFAULT false,
  last_login_at   TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE profiles (
  user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name    TEXT NOT NULL,
  avatar_url      TEXT,
  bio             TEXT,
  exam_track      TEXT,
  academic_level  TEXT,
  goals           TEXT NOT NULL DEFAULT '[]',
  subjects        TEXT NOT NULL DEFAULT '[]',
  onboarded       INTEGER NOT NULL DEFAULT false,
  locale          TEXT NOT NULL DEFAULT 'en-NG',
  timezone        TEXT NOT NULL DEFAULT 'Africa/Lagos',
  streak_days     INTEGER NOT NULL DEFAULT 0,
  focus_minutes   INTEGER NOT NULL DEFAULT 0,
  experience      INTEGER NOT NULL DEFAULT 0,
  last_active_on  TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash      TEXT NOT NULL UNIQUE,
  user_agent      TEXT,
  ip              TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at    TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at      TEXT NOT NULL,
  revoked_at      TEXT
);
CREATE INDEX sessions_user_idx ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

-- ============================================================
-- EXAMINATION CONTENT
-- ============================================================

CREATE TABLE examinations (
  id                   TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  slug                 TEXT NOT NULL UNIQUE,
  name                 TEXT NOT NULL,
  board                TEXT NOT NULL,
  description          TEXT,
  duration_minutes     INTEGER NOT NULL DEFAULT 180,
  default_question_count INTEGER NOT NULL DEFAULT 50,
  passing_score        INTEGER NOT NULL DEFAULT 50,
  colour               TEXT NOT NULL DEFAULT '#4338CA',
  icon                 TEXT,
  position             INTEGER NOT NULL DEFAULT 0,
  is_active            INTEGER NOT NULL DEFAULT true,
  metadata             TEXT NOT NULL DEFAULT '{}',
  created_at           TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE subjects (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  exam_id      TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
  slug         TEXT NOT NULL,
  name         TEXT NOT NULL,
  code         TEXT,
  colour       TEXT NOT NULL DEFAULT '#7C3AED',
  position     INTEGER NOT NULL DEFAULT 0,
  is_compulsory INTEGER NOT NULL DEFAULT false,
  metadata     TEXT NOT NULL DEFAULT '{}',
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (exam_id, slug)
);

CREATE TABLE topics (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  subject_id   TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  slug         TEXT NOT NULL,
  name         TEXT NOT NULL,
  description  TEXT,
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (subject_id, slug)
);

CREATE TABLE questions (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  exam_id       TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
  subject_id    TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  topic_id      TEXT REFERENCES topics(id) ON DELETE SET NULL,
  type          TEXT NOT NULL DEFAULT 'mcq' CHECK (type IN ('mcq','multi','true_false')),
  stem          TEXT NOT NULL,
  difficulty    TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  explanation   TEXT,
  hint          TEXT,
  source        TEXT,
  year          INTEGER,
  tags          TEXT NOT NULL DEFAULT '{}',
  points        INTEGER NOT NULL DEFAULT 1,
  is_active     INTEGER NOT NULL DEFAULT true,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX questions_subject_idx ON questions (subject_id) WHERE is_active;
CREATE INDEX questions_topic_idx ON questions (topic_id) WHERE is_active;
CREATE INDEX questions_exam_idx ON questions (exam_id) WHERE is_active;
CREATE INDEX questions_difficulty_idx ON questions (exam_id, difficulty);
-- (GIN index dropped: SQLite has no GIN; tag lookups use json_each)

CREATE TABLE question_options (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  question_id  TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label        TEXT NOT NULL,
  TEXT         TEXT NOT NULL,
  is_correct   INTEGER NOT NULL DEFAULT false,
  position     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (question_id, label)
);

-- ============================================================
-- ATTEMPTS & RESULTS
-- ============================================================

CREATE TABLE exam_attempts (
  id                 TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id            TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
  mode               TEXT NOT NULL DEFAULT 'cbt' CHECK (mode IN ('cbt','practice','custom','mock')),
  status             TEXT NOT NULL DEFAULT 'in_progress'
                     CHECK (status IN ('in_progress','submitted','abandoned')),
  settings           TEXT NOT NULL DEFAULT '{}',
  total_questions    INTEGER NOT NULL DEFAULT 0,
  answered_count     INTEGER NOT NULL DEFAULT 0,
  correct_count      INTEGER NOT NULL DEFAULT 0,
  incorrect_count    INTEGER NOT NULL DEFAULT 0,
  skipped_count      INTEGER NOT NULL DEFAULT 0,
  score_percent      REAL,
  started_at         TEXT NOT NULL DEFAULT (datetime('now')),
  submitted_at       TEXT,
  deadline_at        TEXT,
  time_used_seconds  INTEGER,
  created_at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX exam_attempts_user_idx ON exam_attempts (user_id, created_at DESC);
CREATE INDEX exam_attempts_status_idx ON exam_attempts (user_id, status);

CREATE TABLE attempt_answers (
  id               TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  attempt_id       TEXT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  question_id      TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  option_id        TEXT REFERENCES question_options(id) ON DELETE SET NULL,
  is_correct       INTEGER,
  time_spent_ms    INTEGER NOT NULL DEFAULT 0,
  answered_at      TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (attempt_id, question_id)
);
CREATE INDEX attempt_answers_attempt_idx ON attempt_answers (attempt_id);

-- Per-question practice history (drives analytics across every context)
CREATE TABLE question_attempts (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id       TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  subject_id        TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  topic_id          TEXT REFERENCES topics(id) ON DELETE SET NULL,
  attempt_id        TEXT REFERENCES exam_attempts(id) ON DELETE CASCADE,
  selected_option_id TEXT REFERENCES question_options(id) ON DELETE SET NULL,
  is_correct        INTEGER,
  context           TEXT NOT NULL DEFAULT 'practice'
                    CHECK (context IN ('practice','cbt','room','tutor','review')),
  time_spent_ms     INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX question_attempts_user_idx ON question_attempts (user_id, created_at DESC);
CREATE INDEX question_attempts_user_subject_idx ON question_attempts (user_id, subject_id, created_at DESC);
CREATE INDEX question_attempts_user_topic_idx ON question_attempts (user_id, topic_id, created_at DESC);

CREATE TABLE bookmarks (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, question_id)
);

-- ============================================================
-- STUDY ROOMS (REAL-time collaboration)
-- ============================================================

CREATE TABLE study_rooms (
  id                 TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  code               TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL,
  description        TEXT,
  owner_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id            TEXT REFERENCES examinations(id) ON DELETE SET NULL,
  subject_id         TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  visibility         TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public')),
  max_participants   INTEGER NOT NULL DEFAULT 8 CHECK (max_participants BETWEEN 2 AND 50),
  require_approval   INTEGER NOT NULL DEFAULT false,
  archived_at        TEXT,
  focused_question_id TEXT REFERENCES questions(id) ON DELETE SET NULL,
  settings           TEXT NOT NULL DEFAULT '{}',
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX study_rooms_visibility_idx ON study_rooms (visibility, created_at DESC) WHERE archived_at IS NULL;
CREATE INDEX study_rooms_subject_idx ON study_rooms (subject_id);

CREATE TABLE room_participants (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  room_id     TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL DEFAULT 'participant' CHECK (role IN ('owner','moderator','participant')),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','left','banned','pending')),
  joined_at   TEXT NOT NULL DEFAULT (datetime('now')),
  left_at     TEXT,
  UNIQUE (room_id, user_id)
);
CREATE INDEX room_participants_room_idx ON room_participants (room_id) WHERE status = 'active';
CREATE INDEX room_participants_user_idx ON room_participants (user_id) WHERE status = 'active';

CREATE TABLE room_messages (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  room_id     TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','question_share','system','answer','file')),
  body        TEXT NOT NULL DEFAULT '',
  payload     TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX room_messages_room_idx ON room_messages (room_id, created_at DESC);

-- ============================================================
-- WHITEBOARD
-- ============================================================

CREATE TABLE whiteboard_documents (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  room_id     TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT 'Board',
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  seq         INTEGER NOT NULL DEFAULT 0,
  cleared_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (room_id)
);

-- Append-only operation log; seq gives total order for conflict-free sync
CREATE TABLE whiteboard_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id      TEXT NOT NULL REFERENCES whiteboard_documents(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  actor_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  type        TEXT NOT NULL CHECK (type IN ('stroke','eraser','text','shape','arrow','image','clear','undo','redo')),
  payload     TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (doc_id, seq)
);
CREATE INDEX whiteboard_events_doc_seq_idx ON whiteboard_events (doc_id, seq);

-- ============================================================
-- COMMUNITIES & SOCIAL
-- ============================================================

CREATE TABLE communities (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  slug         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  description  TEXT,
  kind         TEXT NOT NULL DEFAULT 'general' CHECK (kind IN ('general','exam','subject')),
  exam_id      TEXT REFERENCES examinations(id) ON DELETE SET NULL,
  subject_id   TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  owner_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  icon         TEXT,
  colour       TEXT NOT NULL DEFAULT '#06B6D4',
  member_count INTEGER NOT NULL DEFAULT 0,
  post_count   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE community_members (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','moderator','member')),
  joined_at    TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (community_id, user_id)
);
CREATE INDEX community_members_user_idx ON community_members (user_id);

CREATE TABLE community_posts (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  author_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind         TEXT NOT NULL DEFAULT 'discussion' CHECK (kind IN ('discussion','question','resource')),
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  resource_url TEXT,
  pinned       INTEGER NOT NULL DEFAULT false,
  reply_count  INTEGER NOT NULL DEFAULT 0,
  reaction_count INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX community_posts_community_idx ON community_posts (community_id, created_at DESC);

CREATE TABLE post_comments (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  post_id    TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  author_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX post_comments_post_idx ON post_comments (post_id, created_at);

CREATE TABLE post_reactions (
  post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL DEFAULT 'like' CHECK (reaction IN ('like','helpful','insightful')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE follows (
  follower_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);
CREATE INDEX follows_following_idx ON follows (following_id);

CREATE TABLE content_reports (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('post','comment','message','room','user')),
  target_id   TEXT NOT NULL,
  reason      TEXT NOT NULL,
  details     TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','dismissed')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);
CREATE INDEX content_reports_status_idx ON content_reports (status, created_at DESC);

-- ============================================================
-- STUDY PLANNER
-- ============================================================

CREATE TABLE study_plans (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date   TEXT NOT NULL,
  timezone   TEXT NOT NULL DEFAULT 'Africa/Lagos',
  goal_minutes INTEGER NOT NULL DEFAULT 1200,
  exam_id    TEXT REFERENCES examinations(id) ON DELETE SET NULL,
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived','completed')),
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (end_date >= start_date)
);
CREATE INDEX study_plans_user_idx ON study_plans (user_id, start_date);
CREATE UNIQUE INDEX study_plans_active_user_uidx ON study_plans (user_id) WHERE status = 'active';

CREATE TABLE plan_tasks (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  plan_id           TEXT NOT NULL REFERENCES study_plans(id) ON DELETE CASCADE,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  subject_id        TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  topic_id          TEXT REFERENCES topics(id) ON DELETE SET NULL,
  scheduled_date    TEXT NOT NULL,
  start_time        TEXT,
  duration_minutes  INTEGER NOT NULL DEFAULT 45,
  kind              TEXT NOT NULL DEFAULT 'practice' CHECK (kind IN ('read','practice','revise','mock')),
  exam_id           TEXT REFERENCES examinations(id) ON DELETE SET NULL,
  status            TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','done','skipped')),
  notes             TEXT,
  completed_at      TEXT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX plan_tasks_user_date_idx ON plan_tasks (user_id, scheduled_date);
CREATE INDEX plan_tasks_plan_idx ON plan_tasks (plan_id, scheduled_date);

CREATE TABLE study_sessions (
  id               TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id          TEXT REFERENCES plan_tasks(id) ON DELETE SET NULL,
  subject_id       TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  started_at       TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at         TEXT,
  duration_minutes INTEGER,
  kind             TEXT NOT NULL DEFAULT 'focus' CHECK (kind IN ('focus','revision','mock','room')),
  notes            TEXT
);
CREATE INDEX study_sessions_user_idx ON study_sessions (user_id, started_at DESC);

CREATE TABLE reminders (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id     TEXT REFERENCES plan_tasks(id) ON DELETE CASCADE,
  remind_at   TEXT NOT NULL,
  message     TEXT NOT NULL,
  channel     TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app','email')),
  sent_at     TEXT,
  dismissed_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX reminders_user_idx ON reminders (user_id, remind_at) WHERE sent_at IS NULL AND dismissed_at IS NULL;

-- ============================================================
-- NOTIFICATIONS
-- ============================================================

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  href       TEXT,
  data       TEXT NOT NULL DEFAULT '{}',
  read_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

-- ============================================================
-- AI TUTOR (provider independent)
-- ============================================================

CREATE TABLE ai_conversations (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        TEXT NOT NULL DEFAULT 'New conversation',
  context_type TEXT NOT NULL DEFAULT 'tutor' CHECK (context_type IN ('tutor','room','question','review')),
  context_id   TEXT,
  subject_id   TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ai_conversations_user_idx ON ai_conversations (user_id, updated_at DESC);

CREATE TABLE ai_messages (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  content         TEXT NOT NULL,
  tokens_used     INTEGER,
  provider        TEXT,
  model           TEXT,
  metadata        TEXT NOT NULL DEFAULT '{}',
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ai_messages_conversation_idx ON ai_messages (conversation_id, created_at);

CREATE TABLE ai_insights (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  topic_id   TEXT REFERENCES topics(id) ON DELETE SET NULL,
  payload    TEXT NOT NULL DEFAULT '{}',
  dismissed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ai_insights_user_idx ON ai_insights (user_id, created_at DESC);
