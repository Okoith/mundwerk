-- The key that proves to the push services who is sending. Made at the first start. A new
-- one would end every subscription, so it is part of the backup.
CREATE TABLE push_keys (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

-- A phone that wants notifications. It hangs on its session, so logging out, locking the
-- account and a new start password end the notifications as well.
CREATE TABLE push_devices (
  id TEXT PRIMARY KEY,
  session_hash TEXT NOT NULL UNIQUE REFERENCES sessions (token_hash) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Address and keys as the browser of the phone gave them.
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  wants_timers INTEGER NOT NULL CHECK (wants_timers IN (0, 1)),
  wants_recipes INTEGER NOT NULL CHECK (wants_recipes IN (0, 1)),
  -- When the phone sent its timers last, by its own clock. An older list that arrives later is ignored.
  timers_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX push_devices_user_id ON push_devices (user_id);

-- Times are in milliseconds here, they are only ever compared.
CREATE TABLE push_timers (
  device_id TEXT NOT NULL REFERENCES push_devices (id) ON DELETE CASCADE,
  -- Made on the phone.
  id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  title TEXT NOT NULL,
  step INTEGER NOT NULL,
  text TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  -- Stays for a while after sending, so that a late request of the phone does not send it again.
  is_sent INTEGER NOT NULL DEFAULT 0 CHECK (is_sent IN (0, 1)),
  PRIMARY KEY (device_id, id)
) STRICT, WITHOUT ROWID;

-- New recipes that nobody has been told about yet.
CREATE TABLE push_news (
  recipe_id TEXT PRIMARY KEY REFERENCES recipes (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- What has to go out. A row is removed right before it is sent, so nothing goes out twice.
CREATE TABLE push_outbox (
  id INTEGER PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES push_devices (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('timer', 'recipes')),
  -- What the phone shows, as JSON.
  message TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE INDEX push_outbox_device_id ON push_outbox (device_id);
