-- Recordings on their way to a recipe. The id comes from the phone and becomes the id of
-- the recipe, so that nothing can arise twice.
CREATE TABLE drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('uploaded', 'transcribing', 'structuring', 'ready', 'failed')),
  -- Chosen when the job is created. Switching the service later does not concern it.
  service TEXT NOT NULL CHECK (service IN ('whisper', 'elevenlabs')),
  -- Name below data/recordings. Stays until the draft is saved or discarded.
  audio_file TEXT NOT NULL,
  -- As measured by the phone, only for display.
  audio_seconds REAL,
  transcript TEXT,
  -- What the editor opens, as JSON.
  payload TEXT,
  -- A code, the text for it is in drafts.ts.
  error TEXT,
  -- How often the current stage was started. Keeps a job that takes the server down from doing so forever.
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX drafts_user_id ON drafts (user_id);

-- What an admin can change. A missing row means the default, see settings.ts.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;
