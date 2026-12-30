-- Version 1.3.1 came with the wrong spoons. EL and TL are the ones that stay.
CREATE TABLE ingredients_new (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  -- Always in g or ml for weights and volumes. Empty means "etwas".
  amount REAL CHECK (amount > 0),
  unit TEXT NOT NULL CHECK (
    unit IN (
      'g', 'ml', 'Stück', 'Prise', 'Bund', 'Zehe', 'Scheibe', 'Dose', 'Packung', 'EL', 'TL'
    )
  ),
  -- Only for display: 0.5 kg must not turn into 500 g at the original portions.
  entered_unit TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (recipe_id, position)
) STRICT;

-- A Kochlöffel is no unit any more. As part of the name it still reads the same.
INSERT INTO ingredients_new (id, recipe_id, position, amount, unit, entered_unit, name)
SELECT id, recipe_id, position, amount,
  CASE unit WHEN 'Esslöffel' THEN 'EL' WHEN 'Kochlöffel' THEN 'Stück' ELSE unit END,
  CASE entered_unit WHEN 'Esslöffel' THEN 'EL' WHEN 'Kochlöffel' THEN 'Stück' ELSE entered_unit END,
  CASE unit WHEN 'Kochlöffel' THEN 'Kochlöffel ' || name ELSE name END
FROM ingredients;

DROP TABLE ingredients;
ALTER TABLE ingredients_new RENAME TO ingredients;
