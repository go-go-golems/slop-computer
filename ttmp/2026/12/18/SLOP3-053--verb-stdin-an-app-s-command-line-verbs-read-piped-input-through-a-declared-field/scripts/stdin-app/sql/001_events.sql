CREATE TABLE events(
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,
  data TEXT,
  batch INTEGER,
  at INTEGER
);
