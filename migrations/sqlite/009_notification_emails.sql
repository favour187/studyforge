-- ============================================================
-- NOTIFICATION EMAILS (turn f)
--
-- Notifications now go out by email as well as in-app: one
-- daily study digest per user (today's tasks, overdue work,
-- important unread notifications), controlled by a per-user
-- profiles.email_notify preference.
--
-- The Neon failover mirror gets the same two columns so pinned
-- writes during a quota outage keep working.
-- ============================================================

ALTER TABLE notifications ADD COLUMN emailed_at TEXT;
ALTER TABLE profiles ADD COLUMN email_notify INTEGER NOT NULL DEFAULT 1;

CREATE INDEX notifications_email_idx ON notifications (user_id, emailed_at) WHERE emailed_at IS NULL;
