CREATE TABLE images (
  id TEXT PRIMARY KEY,
  file TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'illustration')),
  owner_id TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  -- Since when no recipe has it, the trash included. Empty while one does.
  unused_since TEXT
) STRICT;

ALTER TABLE recipes ADD COLUMN cover_image_id TEXT REFERENCES images (id) ON DELETE SET NULL;
ALTER TABLE steps ADD COLUMN image_id TEXT REFERENCES images (id) ON DELETE SET NULL;

CREATE INDEX recipes_cover_image_id ON recipes (cover_image_id);
CREATE INDEX steps_image_id ON steps (image_id);
