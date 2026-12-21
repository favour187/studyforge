-- 013: LIVE AI classes — scheduled, taught by an AI teacher in a public room.
-- The AI teacher is a system "user" so class rooms have a real host (never a
-- student) and show up in the public rooms list like any other room.
CREATE TABLE IF NOT EXISTS ai_classes (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  subject_id TEXT,
  subject_name TEXT NOT NULL,
  topic TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 20,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','ended')),
  notified INTEGER NOT NULL DEFAULT 0,
  script TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_classes_status ON ai_classes(status, starts_at);
CREATE INDEX IF NOT EXISTS idx_ai_classes_room ON ai_classes(room_id);

-- The system AI teacher account (cannot log in: hash is not a valid one).
INSERT OR IGNORE INTO users (id, email, password_hash, status, role) VALUES (
  '9f1c2a54-7b0d-5e4f-8a3b-2c6d9e0f1a2b',
  'ai-teacher@studyforge.xyz',
  '!disabled',
  'active',
  'student'
);
INSERT OR IGNORE INTO profiles (user_id, display_name, onboarded, subjects) VALUES (
  '9f1c2a54-7b0d-5e4f-8a3b-2c6d9e0f1a2b',
  'AI Teacher',
  1,
  '[]'
);
