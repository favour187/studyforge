-- 002_planner_alignment.sql
-- Align planner/profile tables with the product design:
--   * profiles gains focus_minutes + experience (focus timer & XP)
--   * study_plans gains goal hours, exam target and an active/archived status
--   * plan_tasks gains a task kind + exam target; `status` is the single source
--     of truth for completion (surfaced as a `completed` alias in queries)

BEGIN;

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS focus_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS experience    integer NOT NULL DEFAULT 0;

ALTER TABLE study_plans
  ADD COLUMN IF NOT EXISTS goal_minutes integer NOT NULL DEFAULT 1200,
  ADD COLUMN IF NOT EXISTS exam_id      uuid REFERENCES examinations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS status       text NOT NULL DEFAULT 'active';

ALTER TABLE study_plans DROP CONSTRAINT IF EXISTS study_plans_status_check;
ALTER TABLE study_plans ADD CONSTRAINT study_plans_status_check
  CHECK (status IN ('active', 'archived', 'completed'));

UPDATE study_plans SET status = 'archived' WHERE archived_at IS NOT NULL AND status = 'active';

ALTER TABLE plan_tasks
  ADD COLUMN IF NOT EXISTS kind    text NOT NULL DEFAULT 'practice',
  ADD COLUMN IF NOT EXISTS exam_id uuid REFERENCES examinations(id) ON DELETE SET NULL;

ALTER TABLE plan_tasks DROP CONSTRAINT IF EXISTS plan_tasks_kind_check;
ALTER TABLE plan_tasks ADD CONSTRAINT plan_tasks_kind_check
  CHECK (kind IN ('read', 'practice', 'revise', 'mock'));

-- Exactly one active plan per user.
CREATE UNIQUE INDEX IF NOT EXISTS study_plans_active_user_uidx
  ON study_plans (user_id) WHERE status = 'active';

CREATE INDEX IF NOT EXISTS plan_tasks_user_date_idx ON plan_tasks (user_id, scheduled_date);

COMMIT;
