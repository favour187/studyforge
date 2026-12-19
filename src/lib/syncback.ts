/**
 * Syncback — pours the Neon failover buffer back into D1.
 *
 * Runs from three places: the daily cron on the worker (00:13 UTC, soon
 * after the quota reset), lazily on the first D1 write that succeeds after
 * an outage, and `node scripts/neon-setup.mjs` diagnostics. Idempotent by
 * design: every merge is INSERT-OR-IGNORE or a last-write-wins upsert, and
 * rows are stamped `neon_synced_at` only after landing in D1.
 *
 * Whiteboard events get their `seq` remapped onto the end of D1's sequence
 * for the room, so an outage's strokes append after (never collide with)
 * pre-outage strokes.
 */
import { execute, queryOne, withTransaction, type QueryResultRow } from "./db";
import { neonQuery, isNeonConfigured, clearPendingWrites, isD1QuotaError, setSyncbackMode } from "./failover";

export interface SyncReport {
  trigger: string;
  skipped?: string;
  synced: Record<string, number>;
  errors: string[];
  startedAt: string;
  finishedAt?: string;
}

interface MirrorTable {
  table: string;
  key: string; // PK column used to mark rows synced
  order: string; // deterministic sync order
  columns: string[];
  // D1 merge SQL with anonymous ? placeholders in column order:
  merge: string;
}

const now = () => new Date().toISOString();

export async function runSyncback(trigger: string): Promise<SyncReport> {
  const report: SyncReport = { trigger, synced: {}, errors: [], startedAt: now() };
  if (!isNeonConfigured()) {
    report.skipped = "neon-not-configured";
    return report;
  }
  // The failover driver stays OFF for the whole run: D1 failures must
  // surface here (skip the run / error the table), never re-buffer.
  setSyncbackMode(true);
  try {
    return await runSyncbackInner(trigger, report);
  } finally {
    setSyncbackMode(false);
  }
}

async function runSyncbackInner(trigger: string, report: SyncReport): Promise<SyncReport> {

  // 1. Only sync while D1 actually accepts writes — otherwise we'd read the
  //    buffer and write it right back into a quota wall.
  try {
    const minute = Math.floor(Date.now() / 60_000) * 60_000;
    await execute(
      `INSERT INTO rate_limits (bucket, bucket_key, window_start, hits) VALUES ('syncback-probe', ?1, ?2, 1)
         ON CONFLICT (bucket, bucket_key, window_start) DO UPDATE SET hits = hits + 1`,
      [`day-${Math.floor(Date.now() / 86_400_000)}`, minute],
    );
  } catch (err) {
    if (isD1QuotaError(err)) {
      report.skipped = "d1-still-quota-blocked";
      return report;
    }
    report.errors.push(`probe: ${err instanceof Error ? err.message : String(err)}`);
    return report;
  }

  // 2. Straight tables: rooms → users → profiles → sessions → reset tokens →
  //    participants → messages → attempts (parents before children so D1's
  //    foreign keys are satisfied).
  const tables: MirrorTable[] = [
    {
      table: "study_rooms",
      key: "id",
      order: "created_at",
      columns: ["id", "code", "name", "description", "owner_id", "exam_id", "subject_id", "visibility", "max_participants", "require_approval", "archived_at", "focused_question_id", "settings", "created_at", "updated_at"],
      merge: `INSERT OR IGNORE INTO study_rooms (id, code, name, description, owner_id, exam_id, subject_id, visibility, max_participants, require_approval, archived_at, focused_question_id, settings, created_at, updated_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)`,
    },
    {
      table: "users",
      key: "id",
      order: "created_at",
      columns: ["id", "email", "password_hash", "role", "status", "email_verified", "last_login_at", "created_at", "updated_at"],
      merge: `INSERT OR IGNORE INTO users (id, email, password_hash, role, status, email_verified, last_login_at, created_at, updated_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)`,
    },
    {
      table: "profiles",
      key: "user_id",
      order: "created_at",
      columns: ["user_id", "display_name", "avatar_url", "bio", "exam_track", "academic_level", "goals", "subjects", "onboarded", "locale", "timezone", "streak_days", "focus_minutes", "experience", "last_active_on", "created_at", "updated_at"],
      merge: `INSERT OR IGNORE INTO profiles (user_id, display_name, avatar_url, bio, exam_track, academic_level, goals, subjects, onboarded, locale, timezone, streak_days, focus_minutes, experience, last_active_on, created_at, updated_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)`,
    },
    {
      table: "sessions",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "token_hash", "user_agent", "ip", "created_at", "last_seen_at", "expires_at", "revoked_at"],
      merge: `INSERT OR IGNORE INTO sessions (id, user_id, token_hash, user_agent, ip, created_at, last_seen_at, expires_at, revoked_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)`,
    },
    {
      table: "password_reset_tokens",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "token_hash", "expires_at", "used_at", "created_at"],
      merge: `INSERT OR IGNORE INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_at)
                VALUES (?1,?2,?3,?4,?5,?6)`,
    },
    {
      table: "communities",
      key: "id",
      order: "created_at",
      columns: ["id", "slug", "name", "description", "kind", "exam_id", "subject_id", "owner_id", "icon", "colour", "member_count", "post_count", "created_at"],
      merge: `INSERT INTO communities (id, slug, name, description, kind, exam_id, subject_id, owner_id, icon, colour, member_count, post_count, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)
                ON CONFLICT (id) DO UPDATE SET
                  member_count = max(communities.member_count, excluded.member_count),
                  post_count = max(communities.post_count, excluded.post_count)`,
    },
    {
      table: "community_members",
      key: "user_id",
      order: "joined_at",
      columns: ["community_id", "user_id", "role", "joined_at"],
      merge: `INSERT OR IGNORE INTO community_members (community_id, user_id, role, joined_at)
                VALUES (?1,?2,?3,?4)`,
    },
    {
      table: "community_posts",
      key: "id",
      order: "created_at",
      columns: ["id", "community_id", "author_id", "kind", "title", "body", "resource_url", "pinned", "reply_count", "reaction_count", "created_at", "updated_at"],
      merge: `INSERT INTO community_posts (id, community_id, author_id, kind, title, body, resource_url, pinned, reply_count, reaction_count, created_at, updated_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
                ON CONFLICT (id) DO UPDATE SET
                  reply_count = max(community_posts.reply_count, excluded.reply_count),
                  reaction_count = max(community_posts.reaction_count, excluded.reaction_count),
                  pinned = excluded.pinned,
                  updated_at = max(community_posts.updated_at, excluded.updated_at)`,
    },
    {
      table: "post_comments",
      key: "id",
      order: "created_at",
      columns: ["id", "post_id", "author_id", "body", "created_at"],
      merge: `INSERT OR IGNORE INTO post_comments (id, post_id, author_id, body, created_at)
                VALUES (?1,?2,?3,?4,?5)`,
    },
    {
      table: "post_reactions",
      key: "user_id",
      order: "created_at",
      columns: ["post_id", "user_id", "reaction", "created_at"],
      merge: `INSERT INTO post_reactions (post_id, user_id, reaction, created_at)
                VALUES (?1,?2,?3,?4)
                ON CONFLICT (post_id, user_id) DO UPDATE SET reaction = excluded.reaction`,
    },
    {
      table: "follows",
      key: "follower_id",
      order: "created_at",
      columns: ["follower_id", "following_id", "created_at"],
      merge: `INSERT OR IGNORE INTO follows (follower_id, following_id, created_at)
                VALUES (?1,?2,?3)`,
    },
    {
      table: "bookmarks",
      key: "user_id",
      order: "created_at",
      columns: ["user_id", "question_id", "note", "created_at"],
      merge: `INSERT INTO bookmarks (user_id, question_id, note, created_at)
                VALUES (?1,?2,?3,?4)
                ON CONFLICT (user_id, question_id) DO UPDATE SET
                  note = COALESCE(excluded.note, bookmarks.note)`,
    },
    {
      table: "ai_conversations",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "title", "context_type", "context_id", "subject_id", "created_at", "updated_at"],
      merge: `INSERT INTO ai_conversations (id, user_id, title, context_type, context_id, subject_id, created_at, updated_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
                ON CONFLICT (id) DO UPDATE SET
                  title = excluded.title,
                  updated_at = max(ai_conversations.updated_at, excluded.updated_at)`,
    },
    {
      table: "ai_messages",
      key: "id",
      order: "created_at",
      columns: ["id", "conversation_id", "role", "content", "tokens_used", "provider", "model", "metadata", "created_at"],
      merge: `INSERT OR IGNORE INTO ai_messages (id, conversation_id, role, content, tokens_used, provider, model, metadata, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)`,
    },
    {
      table: "ai_insights",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "kind", "subject_id", "topic_id", "payload", "dismissed_at", "created_at"],
      merge: `INSERT INTO ai_insights (id, user_id, kind, subject_id, topic_id, payload, dismissed_at, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
                ON CONFLICT (id) DO UPDATE SET
                  dismissed_at = COALESCE(ai_insights.dismissed_at, excluded.dismissed_at)`,
    },
    {
      table: "study_plans",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "title", "start_date", "end_date", "timezone", "goal_minutes", "exam_id", "status", "archived_at", "created_at"],
      merge: `INSERT INTO study_plans (id, user_id, title, start_date, end_date, timezone, goal_minutes, exam_id, status, archived_at, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
                ON CONFLICT (id) DO UPDATE SET
                  status = CASE WHEN study_plans.status != 'active' THEN study_plans.status ELSE excluded.status END,
                  archived_at = COALESCE(study_plans.archived_at, excluded.archived_at)`,
    },
    {
      table: "plan_tasks",
      key: "id",
      order: "created_at",
      columns: ["id", "plan_id", "user_id", "title", "subject_id", "topic_id", "scheduled_date", "start_time", "duration_minutes", "kind", "exam_id", "status", "notes", "completed_at", "created_at", "updated_at"],
      merge: `INSERT INTO plan_tasks (id, plan_id, user_id, title, subject_id, topic_id, scheduled_date, start_time, duration_minutes, kind, exam_id, status, notes, completed_at, created_at, updated_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
                ON CONFLICT (id) DO UPDATE SET
                  status = CASE WHEN excluded.status IN ('done','in_progress') THEN excluded.status ELSE plan_tasks.status END,
                  notes = COALESCE(excluded.notes, plan_tasks.notes),
                  completed_at = COALESCE(plan_tasks.completed_at, excluded.completed_at)`,
    },
    {
      table: "study_sessions",
      key: "id",
      order: "started_at",
      columns: ["id", "user_id", "task_id", "subject_id", "started_at", "ended_at", "duration_minutes", "kind", "notes"],
      merge: `INSERT INTO study_sessions (id, user_id, task_id, subject_id, started_at, ended_at, duration_minutes, kind, notes)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
                ON CONFLICT (id) DO UPDATE SET
                  ended_at = COALESCE(study_sessions.ended_at, excluded.ended_at),
                  duration_minutes = COALESCE(study_sessions.duration_minutes, excluded.duration_minutes)`,
    },
    {
      table: "reminders",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "task_id", "remind_at", "message", "channel", "sent_at", "dismissed_at", "created_at"],
      merge: `INSERT INTO reminders (id, user_id, task_id, remind_at, message, channel, sent_at, dismissed_at, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
                ON CONFLICT (id) DO UPDATE SET
                  sent_at = COALESCE(reminders.sent_at, excluded.sent_at),
                  dismissed_at = COALESCE(reminders.dismissed_at, excluded.dismissed_at)`,
    },
    {
      table: "notifications",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "type", "title", "body", "href", "data", "read_at", "created_at"],
      merge: `INSERT INTO notifications (id, user_id, type, title, body, href, data, read_at, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
                ON CONFLICT (id) DO UPDATE SET
                  read_at = COALESCE(notifications.read_at, excluded.read_at)`,
    },
    {
      table: "content_reports",
      key: "id",
      order: "created_at",
      columns: ["id", "reporter_id", "target_type", "target_id", "reason", "details", "status", "created_at", "resolved_at"],
      merge: `INSERT INTO content_reports (id, reporter_id, target_type, target_id, reason, details, status, created_at, resolved_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
                ON CONFLICT (id) DO UPDATE SET
                  status = CASE WHEN excluded.status != 'open' THEN excluded.status ELSE content_reports.status END,
                  resolved_at = COALESCE(content_reports.resolved_at, excluded.resolved_at)`,
    },
    {
      table: "question_attempts",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "question_id", "subject_id", "topic_id", "attempt_id", "selected_option_id", "is_correct", "context", "time_spent_ms", "created_at"],
      merge: `INSERT OR IGNORE INTO question_attempts (id, user_id, question_id, subject_id, topic_id, attempt_id, selected_option_id, is_correct, context, time_spent_ms, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)`,
    },
    {
      table: "room_participants",
      key: "id",
      order: "joined_at",
      columns: ["id", "room_id", "user_id", "role", "status", "write_access", "joined_at", "left_at"],
      // Deliberately NOT touching `role` on conflict: a D1 owner must never
      // be downgraded by a buffer row that only knows "participant".
      merge: `INSERT INTO room_participants (id, room_id, user_id, role, status, write_access, joined_at, left_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
                ON CONFLICT (room_id, user_id) DO UPDATE SET
                  status = excluded.status,
                  left_at = excluded.left_at,
                  write_access = excluded.write_access`,
    },
    {
      table: "room_messages",
      key: "id",
      order: "created_at",
      columns: ["id", "room_id", "user_id", "kind", "body", "payload", "created_at"],
      merge: `INSERT OR IGNORE INTO room_messages (id, room_id, user_id, kind, body, payload, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7)`,
    },
    {
      table: "exam_attempts",
      key: "id",
      order: "created_at",
      columns: ["id", "user_id", "exam_id", "mode", "status", "settings", "total_questions", "answered_count", "correct_count", "incorrect_count", "skipped_count", "score_percent", "started_at", "submitted_at", "deadline_at", "time_used_seconds", "created_at"],
      merge: `INSERT INTO exam_attempts (id, user_id, exam_id, mode, status, settings, total_questions, answered_count, correct_count, incorrect_count, skipped_count, score_percent, started_at, submitted_at, deadline_at, time_used_seconds, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)
                ON CONFLICT (id) DO UPDATE SET
                  status = excluded.status,
                  answered_count = excluded.answered_count,
                  correct_count = excluded.correct_count,
                  incorrect_count = excluded.incorrect_count,
                  skipped_count = excluded.skipped_count,
                  score_percent = excluded.score_percent,
                  submitted_at = excluded.submitted_at,
                  time_used_seconds = excluded.time_used_seconds`,
    },
    {
      table: "attempt_answers",
      key: "id",
      order: "created_at",
      columns: ["id", "attempt_id", "question_id", "option_id", "is_correct", "time_spent_ms", "answered_at", "created_at"],
      merge: `INSERT INTO attempt_answers (id, attempt_id, question_id, option_id, is_correct, time_spent_ms, answered_at, created_at)
                VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
                ON CONFLICT (attempt_id, question_id) DO UPDATE SET
                  option_id = excluded.option_id,
                  is_correct = excluded.is_correct,
                  time_spent_ms = excluded.time_spent_ms,
                  answered_at = excluded.answered_at`,
    },
  ];

  for (const t of tables) {
    try {
      const marks = t.columns.map((_, i) => `$${i + 1}`).join(", ");
      const rows = await neonQuery<QueryResultRow>(
        `SELECT ${t.columns.join(", ")} FROM ${t.table} WHERE neon_synced_at IS NULL ORDER BY ${t.order} ASC LIMIT 500`,
      );
      let n = 0;
      for (const row of rows) {
        const values = t.columns.map((c) => {
          const v = row[c];
          if (v === undefined) return null;
          if (v instanceof Date) return v.toISOString().slice(0, 19).replace("T", " ");
          return v as unknown;
        });
        await execute(t.merge, values);
        await neonQuery(`UPDATE ${t.table} SET neon_synced_at = now() WHERE ${t.key} = $1`, [String(row[t.key])]);
        n += 1;
      }
      if (n) report.synced[t.table] = n;
    } catch (err) {
      report.errors.push(`${t.table}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. Whiteboard: remap each Neon doc's events onto D1's sequence tail.
  try {
    report.synced.whiteboard = await syncWhiteboards(report.errors);
  } catch (err) {
    report.errors.push(`whiteboard: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 4. Housekeeping: drop rows synced more than 7 days ago (audit-free trim)
  //    and stamp the run.
  for (const t of [...tables.map((x) => x.table), "whiteboard_documents", "whiteboard_events"]) {
    try {
      await neonQuery(`DELETE FROM ${t} WHERE neon_synced_at IS NOT NULL AND neon_synced_at < now() - interval '7 days'`);
    } catch {
      /* cosmetic */
    }
  }
  try {
    await neonQuery(
      `INSERT INTO failover_meta (key, value, updated_at) VALUES ('last_sync', $1, now())
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = now()`,
      [JSON.stringify({ trigger, at: now(), synced: report.synced })],
    );
  } catch {
    /* cosmetic */
  }

  // Close the failover window only when the buffer drained cleanly; with
  // per-table errors some rows may still be Neon-only.
  if (report.errors.length === 0) clearPendingWrites();
  report.finishedAt = now();
  return report;
}

/**
 * Merge one Neon document's buffered events into the D1 document for the
 * same room, remapping seq onto the tail of D1's sequence. Each event is
 * marked synced immediately after insert, so a crash mid-run resumes
 * without duplicating strokes.
 */
async function syncWhiteboards(errors: string[]): Promise<number> {
  const docs = await neonQuery(
    `SELECT id, room_id, seq, cleared_at FROM whiteboard_documents WHERE neon_synced_at IS NULL`,
  );
  let moved = 0;

  for (const d of docs) {
    const d1doc = await queryOne<{ id: string; maxSeq: number }>(
      `SELECT wd.id AS id, COALESCE((SELECT MAX(e.seq) FROM whiteboard_events e WHERE e.doc_id = wd.id), 0) AS maxSeq
         FROM whiteboard_documents wd WHERE wd.room_id = ?1`,
      [String(d.room_id)],
    );

    // The board may have been created entirely during the outage — carry the
    // document over first (rooms always exist in D1; the doc may not).
    const docId = d1doc?.id ?? (await createD1Doc(String(d.room_id)));
    if (!docId) {
      errors.push(`whiteboard: room ${String(d.room_id)} not in D1 — skipping its events`);
      continue;
    }

    const offset = Number(d1doc?.maxSeq ?? 0);
    const events = await neonQuery(
      `SELECT seq, actor_id, type, payload, created_at FROM whiteboard_events
        WHERE doc_id = $1 AND neon_synced_at IS NULL ORDER BY seq ASC`,
      [String(d.id)],
    );

    await withTransaction(async (tx) => {
      let lastSeq = offset;
      for (const e of events) {
        lastSeq = offset + Number(e.seq);
        await tx.query(
          `INSERT OR IGNORE INTO whiteboard_events (doc_id, seq, actor_id, type, payload, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
          [
            docId,
            lastSeq,
            (e.actor_id as string | null) ?? null,
            String(e.type),
            typeof e.payload === "string" ? e.payload : JSON.stringify(e.payload ?? {}),
            String(e.created_at ?? ""),
          ],
        );
        // Mark this event synced right away — resumability over batching.
        await markEventSynced(String(d.id), Number(e.seq));
        moved += 1;
      }
      if (events.length || Number(d.seq) > 0) {
        await tx.query(
          `UPDATE whiteboard_documents SET seq = MAX(seq, ?2), cleared_at = COALESCE(?3, cleared_at), updated_at = datetime('now') WHERE id = ?1`,
          [docId, offset + Number(d.seq), (d.cleared_at as string | null) ?? null],
        );
      }
    });

    await neonQuery(`UPDATE whiteboard_documents SET neon_synced_at = now() WHERE id = $1`, [String(d.id)]);
  }
  return moved;
}

async function markEventSynced(docId: string, seq: number): Promise<void> {
  await neonQuery(`UPDATE whiteboard_events SET neon_synced_at = now() WHERE doc_id = $1 AND seq = $2`, [docId, seq]);
}

async function createD1Doc(roomId: string): Promise<string | null> {
  const doc = await queryOne<{ id: string }>(
    `INSERT INTO whiteboard_documents (room_id, name, created_by, seq) VALUES (?1, 'Board', NULL, 0)
       ON CONFLICT (room_id) DO UPDATE SET seq = whiteboard_documents.seq
       RETURNING id`,
    [roomId],
  );
  return doc?.id ?? null;
}
