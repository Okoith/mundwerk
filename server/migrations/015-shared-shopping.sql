-- The shopping list no longer hangs on the account, so that several people can share one.
-- Everyone is on exactly one list, and gets one here with everything that is on it today.
CREATE TABLE shopping_lists (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE shopping_members (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  list_id TEXT NOT NULL REFERENCES shopping_lists (id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE INDEX shopping_members_list_id ON shopping_members (list_id);

INSERT INTO shopping_members (user_id, list_id, joined_at)
SELECT
  id,
  lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-a' || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM users;

INSERT INTO shopping_lists (id, created_at) SELECT list_id, joined_at FROM shopping_members;

CREATE TABLE shopping_invites (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES shopping_lists (id) ON DELETE CASCADE,
  from_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  to_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  UNIQUE (list_id, to_user_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX shopping_invites_from_user_id ON shopping_invites (from_user_id);
CREATE INDEX shopping_invites_to_user_id ON shopping_invites (to_user_id);

CREATE TABLE new_shopping_recipes (
  list_id TEXT NOT NULL REFERENCES shopping_lists (id) ON DELETE CASCADE,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  portions INTEGER NOT NULL,
  added_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (list_id, recipe_id)
) STRICT, WITHOUT ROWID;

INSERT INTO new_shopping_recipes (list_id, recipe_id, portions, added_by, created_at)
SELECT list_id, recipe_id, portions, user_id, created_at FROM shopping_recipes JOIN shopping_members USING (user_id);

CREATE TABLE new_shopping_items (
  list_id TEXT NOT NULL REFERENCES shopping_lists (id) ON DELETE CASCADE,
  -- Made on the phone, so only unique within one list. Whoever leaves takes it along.
  id TEXT NOT NULL,
  text TEXT NOT NULL,
  added_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (list_id, id)
) STRICT;

-- They are shown in the order they were written down, which is the one of their rows.
INSERT INTO new_shopping_items (list_id, id, text, added_by, created_at)
SELECT list_id, id, text, user_id, created_at FROM shopping_items JOIN shopping_members USING (user_id) ORDER BY shopping_items.rowid;

CREATE TABLE new_shopping_ticks (
  list_id TEXT NOT NULL REFERENCES shopping_lists (id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  -- JSON, what was bought for each unit.
  amounts TEXT NOT NULL,
  ticked_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  PRIMARY KEY (list_id, item_key)
) STRICT, WITHOUT ROWID;

INSERT INTO new_shopping_ticks (list_id, item_key, amounts, ticked_by)
SELECT list_id, item_key, amounts, user_id FROM shopping_ticks JOIN shopping_members USING (user_id);

DROP TABLE shopping_recipes;
DROP TABLE shopping_items;
DROP TABLE shopping_ticks;
ALTER TABLE new_shopping_recipes RENAME TO shopping_recipes;
ALTER TABLE new_shopping_items RENAME TO shopping_items;
ALTER TABLE new_shopping_ticks RENAME TO shopping_ticks;

CREATE INDEX shopping_recipes_recipe_id ON shopping_recipes (recipe_id);

-- "shopping_changes" stays with the account: it is about what one person's phones have sent,
-- wherever it went.
