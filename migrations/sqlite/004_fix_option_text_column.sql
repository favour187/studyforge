-- 004: question_options.text was created with the column NAME "TEXT" (an
-- accidental case-flip during the Postgres -> SQLite codemod). SQLite resolves
-- `o.text` case-insensitively, but the result-set key keeps the declared case,
-- so every read of r.text came back undefined and the quiz showed bare A/B/C/D
-- with no answer text. Rename the column so the key matches what the code reads.
ALTER TABLE question_options RENAME COLUMN "TEXT" TO text;
