ALTER TABLE recipes ADD COLUMN description TEXT NOT NULL DEFAULT '';

-- Also for recipes in the trash. Some may have typed the "Von" themselves.
UPDATE recipes
SET description = CASE
  WHEN trim(origin) LIKE 'von %' THEN 'V' || substr(trim(origin), 2)
  ELSE 'Von ' || trim(origin)
END
WHERE trim(origin) <> '';

ALTER TABLE recipes DROP COLUMN origin;

-- Filled again when the app starts, see server/src/search.ts.
DROP TABLE recipe_search;
CREATE VIRTUAL TABLE recipe_search USING fts5 (
  recipe_id UNINDEXED, title, description, ingredients, tags, author, tokenize = 'trigram'
);
