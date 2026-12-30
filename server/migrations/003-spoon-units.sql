-- SQLite cannot change a CHECK, so the table is built anew with the two spoons.
CREATE TABLE ingredients_new (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  -- Always in g or ml for weights and volumes. Empty means "etwas".
  amount REAL CHECK (amount > 0),
  unit TEXT NOT NULL CHECK (
    unit IN (
      'g', 'ml', 'Stück', 'Prise', 'Bund', 'Zehe', 'Scheibe', 'Dose', 'Packung',
      'Esslöffel', 'Kochlöffel')
  ),
  -- Only for display: 0.5 kg must not turn into 500 g at the original portions.
  entered_unit TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (recipe_id, position)
) STRICT;

INSERT INTO ingredients_new (id, recipe_id, position, amount, unit, entered_unit, name)
SELECT id, recipe_id, position, amount, unit, entered_unit, name FROM ingredients;

DROP TABLE ingredients;
ALTER TABLE ingredients_new RENAME TO ingredients;
