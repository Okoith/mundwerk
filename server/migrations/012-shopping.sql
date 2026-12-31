-- One shopping list per person. The lines are not stored, they are worked out from the
-- recipes as they are now.
CREATE TABLE shopping_recipes (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  portions INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, recipe_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX shopping_recipes_recipe_id ON shopping_recipes (recipe_id);

CREATE TABLE shopping_items (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Made on the phone, so only unique for one person.
  id TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT;

CREATE TABLE shopping_ticks (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  -- JSON, what was bought for each unit.
  amounts TEXT NOT NULL,
  PRIMARY KEY (user_id, item_key)
) STRICT, WITHOUT ROWID;

-- Which changes of a phone have arrived. If only the answer got lost, it sends them again.
CREATE TABLE shopping_changes (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;

CREATE INDEX shopping_changes_created_at ON shopping_changes (created_at);
