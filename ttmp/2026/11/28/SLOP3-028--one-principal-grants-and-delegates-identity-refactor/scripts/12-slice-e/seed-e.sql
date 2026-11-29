-- Slice E addition to ../11-issuer-liveness/seed.sql: a guest's direct grant claimed by
-- the user it became. Before issuers, MoveGrants overwrote created_by with the claimer,
-- so the row reads as made by its own subject; migration 015 and measure.py treat it as
-- the system's (it counts).
INSERT INTO people (id, kind, role, created_at, last_seen_at) VALUES ('usr_rae','user','member',1,1);
INSERT INTO grants (store, subject, level, via, created_by, created_at) VALUES
 ('notes','usr_rae','interact','direct','usr_rae',1);
