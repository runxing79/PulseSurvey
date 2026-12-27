CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  sent_at INTEGER NOT NULL,
  author_name TEXT,
  kind TEXT NOT NULL,
  body TEXT,
  media_name TEXT,
  edited INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS messages_timeline ON messages (sent_at, id);
