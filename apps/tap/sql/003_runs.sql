-- Runs the OG opened explicitly (slop tap <store> run start); runs that only appear on
-- events are listed too, from the events table.
CREATE TABLE runs(
  id TEXT PRIMARY KEY,
  title TEXT,
  started INTEGER,
  ended INTEGER,
  meta TEXT NOT NULL DEFAULT '{}'
);
