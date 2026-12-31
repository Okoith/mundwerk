-- Personal keys for Claude. Revoking deletes the row.
CREATE TABLE mcp_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT
) STRICT;

CREATE INDEX mcp_keys_user_id ON mcp_keys (user_id);

-- One-time addresses for a single photo. They go together with their key.
CREATE TABLE photo_uploads (
  secret_hash TEXT PRIMARY KEY,
  key_id TEXT NOT NULL REFERENCES mcp_keys (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX photo_uploads_key_id ON photo_uploads (key_id);
