CREATE TABLE IF NOT EXISTS messages (
  chat_id TEXT NOT NULL,
  id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('live', 'export')),
  sent_at INTEGER NOT NULL,
  sent_minute INTEGER NOT NULL,
  author_id TEXT,
  author_name TEXT,
  kind TEXT NOT NULL,
  body TEXT,
  media_name TEXT,
  quoted_id TEXT,
  match_text TEXT NOT NULL,
  edited_at INTEGER,
  deleted_at INTEGER,
  PRIMARY KEY (chat_id, id)
);
CREATE INDEX IF NOT EXISTS messages_timeline ON messages (chat_id, sent_at, id);
CREATE INDEX IF NOT EXISTS messages_match ON messages (chat_id, sent_minute, match_text);
CREATE INDEX IF NOT EXISTS messages_author ON messages (chat_id, author_id, sent_at);

CREATE TABLE IF NOT EXISTS sync_status (
  chat_id TEXT PRIMARY KEY,
  connected INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
