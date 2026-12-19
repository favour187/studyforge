-- Neon failover store — the write mirror used while D1's free-tier daily
-- row-write quota is exhausted (resets 00:00 UTC).
--
-- This is a BUFFER, not a second source of truth:
--   * reads keep coming from D1 (reads survive write-quota outages);
--   * when a D1 write fails with the quota error, the statement is
--     translated to Postgres and written here instead;
--   * `src/lib/syncback.ts` (daily cron + lazy on recovery + manual) copies
--     unsynced rows back into D1 and stamps `neon_synced_at`.
--
-- Mirrors keep the SQLite column shapes (TEXT 'YYYY-MM-DD HH:MM:SS' UTC
-- timestamps, 0/1 for booleans) so one translation layer serves every
-- statement and rows round-trip back into D1 byte-identical.
--
-- Deliberate differences from the D1 schema:
--   * no FOREIGN KEYS or CHECKs — parents (rooms, questions, users) usually
--     live in D1 only, and buffer rows must be insertable regardless;
--   * every table carries `neon_synced_at` (NULL = waiting to sync back);
--   * TEXT primary keys get gen_random_uuid() defaults so INSERTs that omit
--     the id (written for SQLite's randomblob() default) keep working.

CREATE TABLE IF NOT EXISTS failover_meta (
  key         TEXT PRIMARY KEY,
  value       TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'student',
  status          TEXT NOT NULL DEFAULT 'active',
  email_verified  SMALLINT NOT NULL DEFAULT 0,
  last_login_at   TEXT,
  created_at      TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  updated_at      TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

CREATE TABLE IF NOT EXISTS profiles (
  user_id         TEXT PRIMARY KEY,
  display_name    TEXT NOT NULL,
  avatar_url      TEXT,
  bio             TEXT,
  exam_track      TEXT,
  academic_level  TEXT,
  goals           TEXT NOT NULL DEFAULT '[]',
  subjects        TEXT NOT NULL DEFAULT '[]',
  onboarded       SMALLINT NOT NULL DEFAULT 0,
  locale          TEXT NOT NULL DEFAULT 'en-NG',
  timezone        TEXT NOT NULL DEFAULT 'Africa/Lagos',
  streak_days     INTEGER NOT NULL DEFAULT 0,
  focus_minutes   INTEGER NOT NULL DEFAULT 0,
  experience      INTEGER NOT NULL DEFAULT 0,
  last_active_on  TEXT,
  created_at      TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  updated_at      TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sessions (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         TEXT NOT NULL,
  token_hash      TEXT NOT NULL UNIQUE,
  user_agent      TEXT,
  ip              TEXT,
  created_at      TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  last_seen_at    TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  expires_at      TEXT NOT NULL,
  revoked_at      TEXT,
  neon_synced_at  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  token_hash  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS study_rooms (
  id                 TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  code               TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL,
  description        TEXT,
  owner_id           TEXT NOT NULL,
  exam_id            TEXT,
  subject_id         TEXT,
  visibility         TEXT NOT NULL DEFAULT 'private',
  max_participants   INTEGER NOT NULL DEFAULT 8,
  require_approval   SMALLINT NOT NULL DEFAULT 0,
  archived_at        TEXT,
  focused_question_id TEXT,
  settings           TEXT NOT NULL DEFAULT '{}',
  created_at         TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  updated_at         TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at     TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS room_participants (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'participant',
  status      TEXT NOT NULL DEFAULT 'active',
  write_access TEXT NOT NULL DEFAULT 'none',
  joined_at   TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  left_at     TEXT,
  neon_synced_at TIMESTAMPTZ,
  UNIQUE (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS room_messages (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     TEXT NOT NULL,
  user_id     TEXT,
  kind        TEXT NOT NULL DEFAULT 'text',
  body        TEXT NOT NULL DEFAULT '',
  payload     TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS room_messages_room_idx ON room_messages (room_id, created_at);

CREATE TABLE IF NOT EXISTS whiteboard_documents (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL DEFAULT 'Board',
  created_by  TEXT,
  seq         BIGINT NOT NULL DEFAULT 0,
  cleared_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  updated_at  TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS whiteboard_events (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  doc_id      TEXT NOT NULL,
  seq         BIGINT NOT NULL,
  actor_id    TEXT,
  type        TEXT NOT NULL,
  payload     TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ,
  UNIQUE (doc_id, seq)
);
CREATE INDEX IF NOT EXISTS whiteboard_events_doc_idx ON whiteboard_events (doc_id, seq);

CREATE TABLE IF NOT EXISTS exam_attempts (
  id                 TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            TEXT NOT NULL,
  exam_id            TEXT NOT NULL,
  mode               TEXT NOT NULL DEFAULT 'cbt',
  status             TEXT NOT NULL DEFAULT 'in_progress',
  settings           TEXT NOT NULL DEFAULT '{}',
  total_questions    INTEGER NOT NULL DEFAULT 0,
  answered_count     INTEGER NOT NULL DEFAULT 0,
  correct_count      INTEGER NOT NULL DEFAULT 0,
  incorrect_count    INTEGER NOT NULL DEFAULT 0,
  skipped_count      INTEGER NOT NULL DEFAULT 0,
  score_percent      DOUBLE PRECISION,
  started_at         TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  submitted_at       TEXT,
  deadline_at        TEXT,
  time_used_seconds  INTEGER,
  created_at         TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at     TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS attempt_answers (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id       TEXT NOT NULL,
  question_id      TEXT NOT NULL,
  option_id        TEXT,
  is_correct       SMALLINT,
  time_spent_ms    INTEGER NOT NULL DEFAULT 0,
  answered_at      TEXT,
  created_at       TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at   TIMESTAMPTZ,
  UNIQUE (attempt_id, question_id)
);

-- Ephemeral: keeps rate limiting honest during an outage. Never synced back.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT NOT NULL,
  bucket_key   TEXT NOT NULL,
  window_start BIGINT NOT NULL,
  hits         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, bucket_key, window_start)
);

-- ---------------------------------------------------------------------------
-- Social, tutor and planner mirrors: every table a signed-in user can write
-- during an outage, so a quota day never takes the whole product down.

CREATE TABLE IF NOT EXISTS communities (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  description  TEXT,
  kind         TEXT NOT NULL DEFAULT 'general',
  exam_id      TEXT,
  subject_id   TEXT,
  owner_id     TEXT,
  icon         TEXT,
  colour       TEXT NOT NULL DEFAULT '#06B6D4',
  member_count INTEGER NOT NULL DEFAULT 0,
  post_count   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS community_members (
  community_id TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT 'member',
  joined_at    TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ,
  PRIMARY KEY (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS community_posts (
  id             TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id   TEXT NOT NULL,
  author_id      TEXT,
  kind           TEXT NOT NULL DEFAULT 'discussion',
  title          TEXT NOT NULL,
  body           TEXT NOT NULL,
  resource_url   TEXT,
  pinned         SMALLINT NOT NULL DEFAULT 0,
  reply_count    INTEGER NOT NULL DEFAULT 0,
  reaction_count INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  updated_at     TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS community_posts_community_idx ON community_posts (community_id, created_at);

CREATE TABLE IF NOT EXISTS post_comments (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id     TEXT NOT NULL,
  author_id   TEXT,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS post_reactions (
  post_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  reaction   TEXT NOT NULL DEFAULT 'like',
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id  TEXT NOT NULL,
  following_id TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ,
  PRIMARY KEY (follower_id, following_id)
);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id     TEXT NOT NULL,
  question_id TEXT NOT NULL,
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, question_id)
);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT 'New conversation',
  context_type TEXT NOT NULL DEFAULT 'tutor',
  context_id   TEXT,
  subject_id   TEXT,
  created_at   TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  updated_at   TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ai_conversations_user_idx ON ai_conversations (user_id, updated_at);

CREATE TABLE IF NOT EXISTS ai_messages (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL,
  role            TEXT NOT NULL,
  content         TEXT NOT NULL,
  tokens_used     INTEGER,
  provider        TEXT,
  model           TEXT,
  metadata        TEXT NOT NULL DEFAULT '{}',
  created_at      TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ai_messages_conversation_idx ON ai_messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS ai_insights (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      TEXT NOT NULL,
  kind         TEXT NOT NULL,
  subject_id   TEXT,
  topic_id     TEXT,
  payload      TEXT NOT NULL DEFAULT '{}',
  dismissed_at TEXT,
  created_at   TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS study_plans (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      TEXT NOT NULL,
  title        TEXT NOT NULL,
  start_date   TEXT NOT NULL,
  end_date     TEXT NOT NULL,
  timezone     TEXT NOT NULL DEFAULT 'Africa/Lagos',
  goal_minutes INTEGER NOT NULL DEFAULT 1200,
  exam_id      TEXT,
  status       TEXT NOT NULL DEFAULT 'active',
  archived_at  TEXT,
  created_at   TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS plan_tasks (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id          TEXT NOT NULL,
  user_id          TEXT NOT NULL,
  title            TEXT NOT NULL,
  subject_id       TEXT,
  topic_id         TEXT,
  scheduled_date   TEXT NOT NULL,
  start_time       TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 45,
  kind             TEXT NOT NULL DEFAULT 'practice',
  exam_id          TEXT,
  status           TEXT NOT NULL DEFAULT 'planned',
  notes            TEXT,
  completed_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  updated_at       TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS plan_tasks_plan_idx ON plan_tasks (plan_id, scheduled_date);

CREATE TABLE IF NOT EXISTS study_sessions (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          TEXT NOT NULL,
  task_id          TEXT,
  subject_id       TEXT,
  started_at       TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  ended_at         TEXT,
  duration_minutes INTEGER,
  kind             TEXT NOT NULL DEFAULT 'focus',
  notes            TEXT,
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS reminders (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      TEXT NOT NULL,
  task_id      TEXT,
  remind_at    TEXT NOT NULL,
  message      TEXT NOT NULL,
  channel      TEXT NOT NULL DEFAULT 'in_app',
  sent_at      TEXT,
  dismissed_at TEXT,
  created_at   TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    TEXT NOT NULL,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  href       TEXT,
  data       TEXT NOT NULL DEFAULT '{}',
  read_at    TEXT,
  created_at TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at);

CREATE TABLE IF NOT EXISTS content_reports (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id TEXT,
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  reason      TEXT NOT NULL,
  details     TEXT,
  status      TEXT NOT NULL DEFAULT 'open',
  created_at  TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  resolved_at TEXT,
  neon_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS question_attempts (
  id                 TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            TEXT NOT NULL,
  question_id        TEXT NOT NULL,
  subject_id         TEXT NOT NULL,
  topic_id           TEXT,
  attempt_id         TEXT,
  selected_option_id TEXT,
  is_correct         SMALLINT,
  context            TEXT NOT NULL DEFAULT 'practice',
  time_spent_ms      INTEGER NOT NULL DEFAULT 0,
  created_at         TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS question_attempts_user_idx ON question_attempts (user_id, created_at);
