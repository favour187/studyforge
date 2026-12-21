-- ============================================================
-- AI PRACTICE SETS (turn g)
--
-- AI-generated practice questions, grounded in that year's REAL
-- past questions so they feel authentic. Stored strictly separate
-- from the real question bank: nothing generated is ever mixed
-- into `questions` (provenance discipline — AI items are always
-- labelled as AI-generated in the UI and here by table).
--
-- One set = one sitting: user picks exam + subject + (optional)
-- year + count; generation is grounded with real same-year past
-- questions; answering gives instant feedback (correct option +
-- explanation) like a tutor, not just a score.
-- ============================================================

CREATE TABLE ai_practice_sets (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id     TEXT REFERENCES examinations(id) ON DELETE SET NULL,
  subject_id  TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  year        INTEGER,
  total       INTEGER NOT NULL,
  answered    INTEGER NOT NULL DEFAULT 0,
  correct     INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','abandoned')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ai_practice_sets_user_idx ON ai_practice_sets (user_id, created_at DESC);

CREATE TABLE ai_practice_questions (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  set_id        TEXT NOT NULL REFERENCES ai_practice_sets(id) ON DELETE CASCADE,
  position      INTEGER NOT NULL,
  stem          TEXT NOT NULL,
  options       TEXT NOT NULL DEFAULT '[]',
  correct_label TEXT NOT NULL,
  explanation   TEXT,
  answered_label TEXT,
  is_correct    INTEGER,
  answered_at   TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ai_practice_questions_set_idx ON ai_practice_questions (set_id, position);
