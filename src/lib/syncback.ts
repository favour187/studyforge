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
