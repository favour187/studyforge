-- Multi-exam preparation: a student can now prepare for several examinations
-- at once (e.g. JAMB + Post-UTME, or WAEC + NECO).
--
--  profiles.exam_ids    JSON array of examination UUIDs the student selected
--  profiles.exam_track  kept as the *primary* track (first selection) so
--                       existing single-track queries and badges keep working.

ALTER TABLE profiles ADD COLUMN exam_ids TEXT NOT NULL DEFAULT '[]';
