-- Whiteboard write access for study rooms.
--
-- Public rooms are open to view, but a joiner must ask the host before they
-- may draw — otherwise anyone landing on a public room could scribble over it.
-- Private rooms keep their old behaviour: holding the 6-digit code already
-- implies the host invited you, so you may draw straight away.
--
--   none      joined a public room, has not asked yet
--   requested asked the host, waiting for an answer
--   granted   may draw
--   denied    host said no (may ask again)

ALTER TABLE room_participants ADD COLUMN write_access TEXT NOT NULL DEFAULT 'none'
  CHECK (write_access IN ('none', 'requested', 'granted', 'denied'));

-- Everyone who could draw before keeps drawing: owners/moderators always, and
-- every existing active member (they joined before this rule existed).
UPDATE room_participants SET write_access = 'granted'
 WHERE role IN ('owner', 'moderator') OR status = 'active';

CREATE INDEX room_participants_write_idx ON room_participants (room_id, write_access)
  WHERE status = 'active';
