CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT '',
  minutes INTEGER,
  base_portions INTEGER NOT NULL CHECK (base_portions BETWEEN 1 AND 20),
  author_id TEXT NOT NULL REFERENCES users (id),
  variant_of TEXT REFERENCES recipes (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  -- Also the version that changes are checked against.
  updated_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;

CREATE INDEX recipes_created_at ON recipes (created_at);
CREATE INDEX recipes_variant_of ON recipes (variant_of);

CREATE TABLE ingredients (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  -- Always in g or ml for weights and volumes. Empty means "etwas".
  amount REAL CHECK (amount > 0),
  unit TEXT NOT NULL CHECK (
    unit IN ('g', 'ml', 'Stück', 'Prise', 'Bund', 'Zehe', 'Scheibe', 'Dose', 'Packung')
  ),
  -- Only for display: 0.5 kg must not turn into 500 g at the original portions.
  entered_unit TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (recipe_id, position)
) STRICT;

CREATE TABLE steps (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  UNIQUE (recipe_id, position)
) STRICT;

CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- Lower case form, for the same reason as in users.
  name_key TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE recipe_tags (
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (recipe_id, tag_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX recipe_tags_tag_id ON recipe_tags (tag_id);
