-- Tap's event log: every event the OG (or a handler) pushes, as sent. The log is the
-- bus: pages and handlers read it; room ticks only say that it grew.
CREATE TABLE events(
  seq INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,          -- ms; the sender's time when given, else the server's
  run TEXT,                     -- one QEMU boot / work session
  source TEXT,                  -- og, cli, http, handler:<name>
  type TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX events_type ON events(type, seq);
CREATE INDEX events_run ON events(run, seq);
CREATE INDEX events_ts ON events(ts);
