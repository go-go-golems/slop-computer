-- Rows handlers keep: one per (view, key), data as JSON. A view is a handler's name,
-- name.<part> for its other outputs (spans), name@<version> while a rebuild runs.
CREATE TABLE derived(
  view TEXT NOT NULL,
  key TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  seq INTEGER,                  -- the event that last changed the row
  ts INTEGER,
  run TEXT,
  PRIMARY KEY(view, key)
);
CREATE INDEX derived_view_ts ON derived(view, ts);
