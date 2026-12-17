-- StudyForge — initial schema
-- Collaborative exam preparation & learning platform

BEGIN;

-- ============================================================
-- ENUM / DOMAIN HELPERS
-- ============================================================

CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text NOT NULL,
  password_hash   text NOT NULL,
  role            text NOT NULL DEFAULT 'student' CHECK (role IN ('student','moderator','admin')),
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  email_verified  boolean NOT NULL DEFAULT false,
  last_login_at   timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE profiles (
  user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name    text NOT NULL,
  avatar_url      text,
  bio             text,
  exam_track      text,                       -- e.g. JAMB, WAEC, NECO, NABTEB, IJMB, JUPEB, POST_UTME
  academic_level  text,                       -- e.g. SS3, JSS3, graduate
  goals           jsonb NOT NULL DEFAULT '[]'::jsonb,
  subjects        jsonb NOT NULL DEFAULT '[]'::jsonb,   -- preferred subject ids/slugs
  onboarded       boolean NOT NULL DEFAULT false,
  locale          text NOT NULL DEFAULT 'en-NG',
  timezone        text NOT NULL DEFAULT 'Africa/Lagos',
  streak_days     integer NOT NULL DEFAULT 0,
  last_active_on  date,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash      text NOT NULL UNIQUE,
  user_agent      text,
  ip              inet,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  revoked_at      timestamptz
);
CREATE INDEX sessions_user_idx ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

-- ============================================================
-- EXAMINATION CONTENT
-- ============================================================

CREATE TABLE examinations (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                 text NOT NULL UNIQUE,
  name                 text NOT NULL,
  board                text NOT NULL,          -- JAMB / WAEC / NECO / NABTEB / IJMB / JUPEB / POST_UTME
  description          text,
  duration_minutes     integer NOT NULL DEFAULT 180,
  default_question_count integer NOT NULL DEFAULT 50,
  passing_score        integer NOT NULL DEFAULT 50,   -- percentage
  colour               text NOT NULL DEFAULT '#4338CA',
  icon                 text,
  position             integer NOT NULL DEFAULT 0,
  is_active            boolean NOT NULL DEFAULT true,
  metadata             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subjects (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id      uuid NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
  slug         text NOT NULL,
  name         text NOT NULL,
  code         text,
  colour       text NOT NULL DEFAULT '#7C3AED',
  position     integer NOT NULL DEFAULT 0,
  is_compulsory boolean NOT NULL DEFAULT false,
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_id, slug)
);

CREATE TABLE topics (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id   uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  slug         text NOT NULL,
  name         text NOT NULL,
  description  text,
  position     integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject_id, slug)
);

CREATE TABLE questions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id       uuid NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
  subject_id    uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  topic_id      uuid REFERENCES topics(id) ON DELETE SET NULL,
  type          text NOT NULL DEFAULT 'mcq' CHECK (type IN ('mcq','multi','true_false')),
  stem          text NOT NULL,
  difficulty    text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  explanation   text,
  hint          text,
  source        text,
  year          integer,
  tags          text[] NOT NULL DEFAULT '{}',
  points        integer NOT NULL DEFAULT 1,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX questions_subject_idx ON questions (subject_id) WHERE is_active;
CREATE INDEX questions_topic_idx ON questions (topic_id) WHERE is_active;
CREATE INDEX questions_exam_idx ON questions (exam_id) WHERE is_active;
CREATE INDEX questions_difficulty_idx ON questions (exam_id, difficulty);
CREATE INDEX questions_tags_idx ON questions USING gin (tags);

CREATE TABLE question_options (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id  uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label        text NOT NULL,                 -- A, B, C, D
  text         text NOT NULL,
  is_correct   boolean NOT NULL DEFAULT false,
  position     integer NOT NULL DEFAULT 0,
  UNIQUE (question_id, label)
);

-- ============================================================
-- ATTEMPTS & RESULTS
-- ============================================================

CREATE TABLE exam_attempts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id            uuid NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
  mode               text NOT NULL DEFAULT 'cbt' CHECK (mode IN ('cbt','practice','custom','mock')),
  status             text NOT NULL DEFAULT 'in_progress'
                     CHECK (status IN ('in_progress','submitted','abandoned')),
  settings           jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {subjects:[], count, shuffleSeed}
  total_questions    integer NOT NULL DEFAULT 0,
  answered_count     integer NOT NULL DEFAULT 0,
  correct_count      integer NOT NULL DEFAULT 0,
  incorrect_count    integer NOT NULL DEFAULT 0,
  skipped_count      integer NOT NULL DEFAULT 0,
  score_percent      numeric(5,2),
  started_at         timestamptz NOT NULL DEFAULT now(),
  submitted_at       timestamptz,
  deadline_at        timestamptz,                            -- started + duration
  time_used_seconds  integer,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX exam_attempts_user_idx ON exam_attempts (user_id, created_at DESC);
CREATE INDEX exam_attempts_status_idx ON exam_attempts (user_id, status);

CREATE TABLE attempt_answers (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id       uuid NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  question_id      uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  option_id        uuid REFERENCES question_options(id) ON DELETE SET NULL,
  is_correct       boolean,
  time_spent_ms    integer NOT NULL DEFAULT 0,
  answered_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attempt_id, question_id)
);
CREATE INDEX attempt_answers_attempt_idx ON attempt_answers (attempt_id);

-- Per-question practice history (drives analytics across every context)
CREATE TABLE question_attempts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id       uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  subject_id        uuid NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  topic_id          uuid REFERENCES topics(id) ON DELETE SET NULL,
  attempt_id        uuid REFERENCES exam_attempts(id) ON DELETE CASCADE,
  selected_option_id uuid REFERENCES question_options(id) ON DELETE SET NULL,
  is_correct        boolean,
  context           text NOT NULL DEFAULT 'practice'
                    CHECK (context IN ('practice','cbt','room','tutor','review')),
  time_spent_ms     integer NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX question_attempts_user_idx ON question_attempts (user_id, created_at DESC);
CREATE INDEX question_attempts_user_subject_idx ON question_attempts (user_id, subject_id, created_at DESC);
CREATE INDEX question_attempts_user_topic_idx ON question_attempts (user_id, topic_id, created_at DESC);

CREATE TABLE bookmarks (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, question_id)
);

-- ============================================================
-- STUDY ROOMS (real-time collaboration)
-- ============================================================

CREATE TABLE study_rooms (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code               text NOT NULL UNIQUE,          -- short join code
  name               text NOT NULL,
  description        text,
  owner_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id            uuid REFERENCES examinations(id) ON DELETE SET NULL,
  subject_id         uuid REFERENCES subjects(id) ON DELETE SET NULL,
  visibility         text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public')),
  max_participants   integer NOT NULL DEFAULT 8 CHECK (max_participants BETWEEN 2 AND 50),
  require_approval   boolean NOT NULL DEFAULT false,
  archived_at        timestamptz,
  focused_question_id uuid REFERENCES questions(id) ON DELETE SET NULL,
  settings           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX study_rooms_visibility_idx ON study_rooms (visibility, created_at DESC) WHERE archived_at IS NULL;
CREATE INDEX study_rooms_subject_idx ON study_rooms (subject_id);

CREATE TABLE room_participants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     uuid NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'participant' CHECK (role IN ('owner','moderator','participant')),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','left','banned','pending')),
  joined_at   timestamptz NOT NULL DEFAULT now(),
  left_at     timestamptz,
  UNIQUE (room_id, user_id)
);
CREATE INDEX room_participants_room_idx ON room_participants (room_id) WHERE status = 'active';
CREATE INDEX room_participants_user_idx ON room_participants (user_id) WHERE status = 'active';

CREATE TABLE room_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     uuid NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  kind        text NOT NULL DEFAULT 'text' CHECK (kind IN ('text','question_share','system','answer','file')),
  body        text NOT NULL DEFAULT '',
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX room_messages_room_idx ON room_messages (room_id, created_at DESC);

-- ============================================================
-- WHITEBOARD
-- ============================================================

CREATE TABLE whiteboard_documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     uuid NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  name        text NOT NULL DEFAULT 'Board',
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  seq         bigint NOT NULL DEFAULT 0,           -- monotonic event counter
  cleared_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id)
);

-- Append-only operation log; seq gives total order for conflict-free sync
CREATE TABLE whiteboard_events (
  id          bigserial PRIMARY KEY,
  doc_id      uuid NOT NULL REFERENCES whiteboard_documents(id) ON DELETE CASCADE,
  seq         bigint NOT NULL,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  type        text NOT NULL CHECK (type IN ('stroke','eraser','text','shape','arrow','image','clear','undo','redo')),
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (doc_id, seq)
);
CREATE INDEX whiteboard_events_doc_seq_idx ON whiteboard_events (doc_id, seq);

-- ============================================================
-- COMMUNITIES & SOCIAL
-- ============================================================

CREATE TABLE communities (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         text NOT NULL UNIQUE,
  name         text NOT NULL,
  description  text,
  kind         text NOT NULL DEFAULT 'general' CHECK (kind IN ('general','exam','subject')),
  exam_id      uuid REFERENCES examinations(id) ON DELETE SET NULL,
  subject_id   uuid REFERENCES subjects(id) ON DELETE SET NULL,
  owner_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  icon         text,
  colour       text NOT NULL DEFAULT '#06B6D4',
  member_count integer NOT NULL DEFAULT 0,
  post_count   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_members (
  community_id uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','moderator','member')),
  joined_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (community_id, user_id)
);
CREATE INDEX community_members_user_idx ON community_members (user_id);

CREATE TABLE community_posts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  author_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  kind         text NOT NULL DEFAULT 'discussion' CHECK (kind IN ('discussion','question','resource')),
  title        text NOT NULL,
  body         text NOT NULL,
  resource_url text,
  pinned       boolean NOT NULL DEFAULT false,
  reply_count  integer NOT NULL DEFAULT 0,
  reaction_count integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX community_posts_community_idx ON community_posts (community_id, created_at DESC);

CREATE TABLE post_comments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id    uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  author_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX post_comments_post_idx ON post_comments (post_id, created_at);

CREATE TABLE post_reactions (
  post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction text NOT NULL DEFAULT 'like' CHECK (reaction IN ('like','helpful','insightful')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE follows (
  follower_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);
CREATE INDEX follows_following_idx ON follows (following_id);

CREATE TABLE content_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES users(id) ON DELETE SET NULL,
  target_type text NOT NULL CHECK (target_type IN ('post','comment','message','room','user')),
  target_id   uuid NOT NULL,
  reason      text NOT NULL,
  details     text,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','dismissed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX content_reports_status_idx ON content_reports (status, created_at DESC);

-- ============================================================
-- STUDY PLANNER
-- ============================================================

CREATE TABLE study_plans (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      text NOT NULL,
  start_date date NOT NULL,
  end_date   date NOT NULL,
  timezone   text NOT NULL DEFAULT 'Africa/Lagos',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX study_plans_user_idx ON study_plans (user_id, start_date);

CREATE TABLE plan_tasks (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id           uuid NOT NULL REFERENCES study_plans(id) ON DELETE CASCADE,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title             text NOT NULL,
  subject_id        uuid REFERENCES subjects(id) ON DELETE SET NULL,
  topic_id          uuid REFERENCES topics(id) ON DELETE SET NULL,
  scheduled_date    date NOT NULL,
  start_time        time,
  duration_minutes  integer NOT NULL DEFAULT 45,
  status            text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','done','skipped')),
  notes             text,
  completed_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX plan_tasks_user_date_idx ON plan_tasks (user_id, scheduled_date);
CREATE INDEX plan_tasks_plan_idx ON plan_tasks (plan_id, scheduled_date);

CREATE TABLE study_sessions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id          uuid REFERENCES plan_tasks(id) ON DELETE SET NULL,
  subject_id       uuid REFERENCES subjects(id) ON DELETE SET NULL,
  started_at       timestamptz NOT NULL DEFAULT now(),
  ended_at         timestamptz,
  duration_minutes integer,
  kind             text NOT NULL DEFAULT 'focus' CHECK (kind IN ('focus','revision','mock','room')),
  notes            text
);
CREATE INDEX study_sessions_user_idx ON study_sessions (user_id, started_at DESC);

CREATE TABLE reminders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id     uuid REFERENCES plan_tasks(id) ON DELETE CASCADE,
  remind_at   timestamptz NOT NULL,
  message     text NOT NULL,
  channel     text NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app','email')),
  sent_at     timestamptz,
  dismissed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reminders_user_idx ON reminders (user_id, remind_at) WHERE sent_at IS NULL AND dismissed_at IS NULL;

-- ============================================================
-- NOTIFICATIONS
-- ============================================================

CREATE TABLE notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       text NOT NULL,           -- room_invite, result_ready, reminder, follow, community_reply, ...
  title      text NOT NULL,
  body       text NOT NULL DEFAULT '',
  href       text,
  data       jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

-- ============================================================
-- AI TUTOR (provider independent)
-- ============================================================

CREATE TABLE ai_conversations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        text NOT NULL DEFAULT 'New conversation',
  context_type text NOT NULL DEFAULT 'tutor' CHECK (context_type IN ('tutor','room','question','review')),
  context_id   uuid,
  subject_id   uuid REFERENCES subjects(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_conversations_user_idx ON ai_conversations (user_id, updated_at DESC);

CREATE TABLE ai_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('user','assistant','system')),
  content         text NOT NULL,
  tokens_used     integer,
  provider        text,
  model           text,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_messages_conversation_idx ON ai_messages (conversation_id, created_at);

CREATE TABLE ai_insights (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL,           -- weak_topic, strong_topic, recommendation, study_nudge
  subject_id uuid REFERENCES subjects(id) ON DELETE SET NULL,
  topic_id   uuid REFERENCES topics(id) ON DELETE SET NULL,
  payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_insights_user_idx ON ai_insights (user_id, created_at DESC);

COMMIT;
