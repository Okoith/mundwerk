-- Which ingredients belong to a step, as Claude or a person said it. A step without an
-- entry is left to the text recognition in shared/step-details.ts.
CREATE TABLE step_ingredients (
  step_id TEXT NOT NULL REFERENCES steps (id) ON DELETE CASCADE,
  ingredient_id TEXT NOT NULL REFERENCES ingredients (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  -- Part of the whole amount. Empty means that nobody said how much.
  share REAL CHECK (share > 0 AND share <= 1),
  PRIMARY KEY (step_id, ingredient_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX step_ingredients_ingredient_id ON step_ingredients (ingredient_id);

-- One row per call of the paid API, written before the call begins.
CREATE TABLE ai_usage (
  id TEXT PRIMARY KEY,
  -- Empty for the trial by hand, and after an account is gone.
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('recording', 'tidy', 'trial')),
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

CREATE INDEX ai_usage_day ON ai_usage (day);

-- "Aufräumen" in the editor. The id comes from the phone, asking twice is paid once.
CREATE TABLE tidy_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'ready', 'failed')),
  -- The recipe as it was in the editor, and the proposal. Both as JSON.
  input TEXT NOT NULL,
  result TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX tidy_jobs_user_id ON tidy_jobs (user_id);
