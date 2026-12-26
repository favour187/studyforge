-- 003: AI practice mirror tables.
-- The AI practice paper (migrations/sqlite/010 + 014) was never mirrored to
-- Neon, so when D1's daily write quota ran out, saving a generated paper
-- failed with "relation does not exist" and the student saw a generic 500.
-- Same conventions as 001_failover.sql: no FKs/CHECKs, TEXT ids, and
-- neon_synced_at marks rows waiting to sync back to D1 (syncback.ts already
-- registers both tables). Additive only — safe to re-run.

CREATE TABLE IF NOT EXISTS ai_practice_sets (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          TEXT NOT NULL,
  exam_id          TEXT,
  subject_id       TEXT,
  year             INTEGER,
  total            INTEGER NOT NULL,
  answered         INTEGER NOT NULL DEFAULT 0,
  correct          INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'active',
  writing_lease    TEXT,
  writing_attempts INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ai_practice_sets_user_idx ON ai_practice_sets (user_id, created_at);

CREATE TABLE IF NOT EXISTS ai_practice_questions (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id          TEXT NOT NULL,
  position        INTEGER NOT NULL,
  stem            TEXT NOT NULL,
  options         TEXT NOT NULL DEFAULT '[]',
  correct_label   TEXT NOT NULL,
  explanation     TEXT,
  answered_label  TEXT,
  is_correct      INTEGER,
  answered_at     TEXT,
  created_at      TEXT NOT NULL DEFAULT to_char((now() AT TIME ZONE 'utc'),'YYYY-MM-DD HH24:MI:SS'),
  neon_synced_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ai_practice_questions_set_idx ON ai_practice_questions (set_id, position);
