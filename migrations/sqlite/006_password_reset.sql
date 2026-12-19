-- Password reset tokens.
--
-- One row per issued reset link. The token itself is stored hashed so a
-- database leak cannot be turned into account takeovers; only the holder of
-- the emailed link can redeem it. `expires_at` is set to 30 minutes at
-- issue time and `used_at` is stamped on success, so a token is single-use.

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  token_hash  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_reset_tokens_user
  ON password_reset_tokens (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reset_tokens_hash
  ON password_reset_tokens (token_hash);
