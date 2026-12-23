-- 014: streaming AI practice sets — the paper is written while the student
-- solves. writing_lease serialises concurrent writers (two open tabs);
-- writing_attempts gives up gracefully after repeated provider failures.
ALTER TABLE ai_practice_sets ADD COLUMN writing_lease TEXT;
ALTER TABLE ai_practice_sets ADD COLUMN writing_attempts INTEGER NOT NULL DEFAULT 0;
