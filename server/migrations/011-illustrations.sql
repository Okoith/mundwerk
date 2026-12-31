-- The painted picture of a recipe, shown while there is no photo of its own.
ALTER TABLE recipes ADD COLUMN illustration_id TEXT REFERENCES images (id) ON DELETE SET NULL;

CREATE INDEX recipes_illustration_id ON recipes (illustration_id);

-- One row per recipe that a picture was wanted for. None means: never tried.
CREATE TABLE illustrations (
  recipe_id TEXT PRIMARY KEY REFERENCES recipes (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'painting', 'ready', 'failed', 'removed')),
  error TEXT,
  -- How often it was begun since it was last wanted.
  attempts INTEGER NOT NULL DEFAULT 0,
  -- Who tapped on "Neu malen". Empty if it is painted on its own.
  requested_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  -- The checked answer of Claude as JSON. After a restart it is not paid again.
  scene TEXT,
  updated_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX illustrations_status ON illustrations (status);

-- A CHECK cannot be changed, so the table is built anew. Every entry stays, in its order.
CREATE TABLE ai_usage_new (
  id TEXT PRIMARY KEY,
  -- Empty for the trial by hand, for pictures painted on their own, and after an account is gone.
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('recording', 'tidy', 'illustration', 'trial')),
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
