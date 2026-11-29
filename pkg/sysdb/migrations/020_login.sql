-- SLOP3-027 round g-4 prep: a person's CLI login is marked, not recognised
-- by its shape (a root delegate with no store list and canDelegate, which a
-- person can also mint by hand, at view): login is set only by the device
-- login (slop auth login, /device). A login sees and revokes every delegate
-- of its person; any other delegate only itself and the ones made from it.
-- Existing logins are the delegates a device login approved.
ALTER TABLE delegates ADD COLUMN login INTEGER NOT NULL DEFAULT 0;
UPDATE delegates SET login = 1 WHERE parent IS NULL AND id IN (SELECT delegate_id FROM device_codes WHERE delegate_id IS NOT NULL);
