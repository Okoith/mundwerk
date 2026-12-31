-- A draft can now also come from photos of a page. Two constraints change, so the table is
-- built anew. Every draft stays as it is, with its recording.
CREATE TABLE drafts_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('recording', 'photos')),
  -- "receiving": photos arrive one by one, and nobody has said yet that these are all.
  -- "asking": several recipes were on the photos, and a person has to say which one is meant.
  status TEXT NOT NULL CHECK (status IN ('receiving', 'uploaded', 'transcribing', 'structuring', 'asking', 'ready', 'failed')),
  -- Chosen when the job is created. Switching the service later does not concern it. Only for recordings.
  service TEXT CHECK (service IN ('whisper', 'elevenlabs')),
  -- Name below data/recordings. Stays until the draft is saved or discarded. Only for recordings.
  audio_file TEXT,
  -- As measured by the phone, only for display.
  audio_seconds REAL,
  -- What was heard, or what is written on the photos.
  transcript TEXT,
  -- Names of the recipes on the photos, as JSON, and the one that was chosen.
  choices TEXT,
  wanted TEXT,
  -- What the editor opens, as JSON.
  payload TEXT,
  -- A code, the text for it is in stage-messages.ts.
  error TEXT,
  -- How often the current stage was started. Keeps a job that takes the server down from doing so forever.
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((kind = 'recording') = (service IS NOT NULL)),
  CHECK ((kind = 'recording') = (audio_file IS NOT NULL))
) STRICT;

INSERT INTO drafts_new (id, user_id, kind, status, service, audio_file, audio_seconds, transcript, payload, error, attempts, created_at, updated_at)
SELECT id, user_id, 'recording', status, service, audio_file, audio_seconds, transcript, payload, error, attempts, created_at, updated_at
FROM drafts;

DROP TABLE drafts;
ALTER TABLE drafts_new RENAME TO drafts;
CREATE INDEX drafts_user_id ON drafts (user_id);

-- Files are data/draft-photos/<id>.webp. Not in the backup, like recordings.
CREATE TABLE draft_photos (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL REFERENCES drafts (id) ON DELETE CASCADE,
  position INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX draft_photos_draft_id ON draft_photos (draft_id);

-- Photos of the page that someone wanted to keep. Files are data/images/originals/<id>.webp.
CREATE TABLE recipe_originals (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  position INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX recipe_originals_recipe_id ON recipe_originals (recipe_id);

-- One more purpose. Every entry stays, in its order.
CREATE TABLE ai_usage_new (
  id TEXT PRIMARY KEY,
  -- Empty for the trial by hand, for pictures painted on their own, and after an account is gone.
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('recording', 'photo', 'tidy', 'illustration', 'trial')),
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
  error TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  -- Millionths of a dollar. Until the real costs are known, the most it can become.
  cost INTEGER NOT NULL,
  is_estimate INTEGER NOT NULL CHECK (is_estimate IN (0, 1)),
  milliseconds INTEGER,
  -- Calendar day in Germany, the limits are meant that way.
  day TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

INSERT INTO ai_usage_new
  (rowid, id, user_id, purpose, model, status, error, input_tokens, output_tokens, cost, is_estimate, milliseconds, day, created_at)
SELECT rowid, id, user_id, purpose, model, status, error, input_tokens, output_tokens, cost, is_estimate, milliseconds, day, created_at
FROM ai_usage;

DROP TABLE ai_usage;
ALTER TABLE ai_usage_new RENAME TO ai_usage;
CREATE INDEX ai_usage_day ON ai_usage (day);
