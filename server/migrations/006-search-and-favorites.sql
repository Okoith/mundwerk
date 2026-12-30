-- Every three letters are indexed, so that parts of words are found. The text is written by
-- server/src/search.ts, which also fills in everything there is whenever the app starts.
CREATE VIRTUAL TABLE recipe_search USING fts5 (
  recipe_id UNINDEXED, title, origin, ingredients, tags, author, tokenize = 'trigram'
);

CREATE TABLE favorites (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, recipe_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX favorites_recipe_id ON favorites (recipe_id);
