-- 005: how many distinct exam years a question has appeared in.
--
-- Past papers recycle questions heavily, so a stem that shows up in 2005,
-- 2009 and 2013 is far more likely to appear again than a one-off. Practice
-- selection samples with this as its weight, which is what pushes the
-- high-yield repeated questions to the front of a paper.
ALTER TABLE questions ADD COLUMN repetition_count INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_questions_repetition ON questions (exam_id, repetition_count DESC);
