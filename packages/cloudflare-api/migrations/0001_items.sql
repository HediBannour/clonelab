CREATE TABLE items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('url', 'image', 'video')),
  pattern TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
  -- SHA-256 of the content: sending the same item twice does not create it twice.
  fingerprint TEXT NOT NULL UNIQUE,
  -- The validated item, as JSON. It holds measurements and settings, never code.
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX items_listing ON items (status, created_at DESC, id DESC);

-- Counts per hour and per day. The visitor is a hash that changes every day, never an address.
CREATE TABLE rate_limits (
  bucket TEXT NOT NULL,
  period TEXT NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY (bucket, period)
) WITHOUT ROWID;

-- One random value per day, deleted the day after: old hashes cannot be traced back.
CREATE TABLE salts (
  day TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
