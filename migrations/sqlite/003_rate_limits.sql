-- 003: global rate-limit counters.
--
-- The in-memory limiter in src/lib/api.ts only sees one Worker isolate, so a
-- distributed caller could take a fresh bucket on every request. These rows
-- live in D1 and are therefore shared by every isolate.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT    NOT NULL,
  bucket_key   TEXT    NOT NULL,
  window_start INTEGER NOT NULL,
  hits         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, bucket_key, window_start)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits (window_start);
