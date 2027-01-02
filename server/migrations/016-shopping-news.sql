-- The third switch for notifications. Off, also for phones that get others already.
ALTER TABLE push_devices ADD COLUMN wants_shopping INTEGER NOT NULL DEFAULT 0 CHECK (wants_shopping IN (0, 1));

-- What was added to a shared list and has not been told to the others yet.
CREATE TABLE shopping_news (
  list_id TEXT NOT NULL REFERENCES shopping_lists (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('item', 'recipe')),
  -- Only the id: what it says, and whether it is still needed, is looked up when it is told.
  entry_id TEXT NOT NULL,
  added_by TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- In milliseconds, like the other times of the notifications.
  created_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, kind, entry_id)
) STRICT;

-- SQLite cannot change a check, so the table is made anew.
CREATE TABLE new_push_outbox (
  id INTEGER PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES push_devices (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('timer', 'recipes', 'invite', 'shopping')),
  -- The invitation or the list it is about. If that is over, nothing goes out.
  subject TEXT,
  -- What the phone shows, as JSON.
  message TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
) STRICT;

INSERT INTO new_push_outbox (id, device_id, kind, message, due_at, expires_at, attempts)
SELECT id, device_id, kind, message, due_at, expires_at, attempts FROM push_outbox;

DROP TABLE push_outbox;
ALTER TABLE new_push_outbox RENAME TO push_outbox;
CREATE INDEX push_outbox_device_id ON push_outbox (device_id);
