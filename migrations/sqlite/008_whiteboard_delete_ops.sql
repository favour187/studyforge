-- Allow 'delete' ops in whiteboard_events.
--
-- The eraser and Undo emit { type: "delete", targetId } events, but the
-- original CHECK constraint predated them and only listed
-- stroke/eraser/text/shape/arrow/image/clear/undo/redo. Every delete op
-- failed the CHECK on INSERT: the server dropped it, the stroke looked
-- erased locally (optimistic apply) and then reappeared on the next
-- refresh. SQLite cannot ALTER a CHECK, so the table is rebuilt.

CREATE TABLE whiteboard_events_v2 (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id      TEXT NOT NULL REFERENCES whiteboard_documents(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  actor_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  type        TEXT NOT NULL CHECK (type IN ('stroke','eraser','text','shape','arrow','image','clear','undo','redo','delete')),
  payload     TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (doc_id, seq)
);

INSERT INTO whiteboard_events_v2 (id, doc_id, seq, actor_id, type, payload, created_at)
  SELECT id, doc_id, seq, actor_id, type, payload, created_at FROM whiteboard_events;

DROP TABLE whiteboard_events;
ALTER TABLE whiteboard_events_v2 RENAME TO whiteboard_events;
