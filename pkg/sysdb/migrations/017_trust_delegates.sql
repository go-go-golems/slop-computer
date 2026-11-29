-- SLOP3-028 phase 5 (§10.5 root switch #4, O6): trust in a Go module is a
-- trust delegate. Its holder is the app (holder_kind 'app', holder_ref the
-- app store's id), its subject the admin who trusted it, its limits read
-- effects with admin power at most admin, and module names the module it
-- is for (module_config the admin's configuration of it). It is current
-- while not revoked and its subject is still an admin (what app_modules'
-- "current" meant). Every app_modules row moves here; untrusting revokes.
ALTER TABLE delegates ADD COLUMN module TEXT;
ALTER TABLE delegates ADD COLUMN module_config TEXT;
CREATE UNIQUE INDEX delegates_trust ON delegates (holder_ref, module) WHERE holder_kind = 'app' AND revoked_at IS NULL;

INSERT INTO delegates (id, parent, subject, issued_by, holder_kind, holder_ref, name, stores, max_level, effects,
                       admin, can_delegate, budget, spent, claims, created_at, module, module_config)
SELECT 'dlg_' || lower(hex(randomblob(12))), NULL, granted_by, granted_by, 'app', app,
       'trust ' || app || ' with ' || module, NULL, 'admin', 'read', 1, 0, -1, 0, NULL, granted_at, module, config
FROM app_modules;
DROP TABLE app_modules;
