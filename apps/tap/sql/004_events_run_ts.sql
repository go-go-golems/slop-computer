-- x.runStart(e.run) is a subquery per row: (SELECT min(ts) FROM events WHERE run = ?).
-- With (run, ts) it is one index seek instead of a scan of the run.
CREATE INDEX events_run_ts ON events(run, ts);
