-- SLOP3-028 phase 3: delegates replace tokens. A delegate says "its holder
-- may act as its subject, within these limits"; a personal token is a root
-- delegate held by whoever presents its secret (holder bearer). Every token
-- moves here with the same id and the same secret hash, so stored CLI
-- logins keep working; new delegates get dlg_ ids.

CREATE TABLE delegates (
  id           TEXT PRIMARY KEY,                 -- tok_… (migrated tokens) or dlg_…
  parent       TEXT REFERENCES delegates(id) ON DELETE CASCADE, -- NULL for a root
  subject      TEXT NOT NULL,                    -- usr_…, vis_…, store:<id>
  issued_by    TEXT NOT NULL,                    -- the principal id that minted it
  holder_kind  TEXT NOT NULL CHECK (holder_kind IN ('bearer','pairing','store','app')),
  holder_ref   TEXT,                             -- secret or code hash; store id; app id
  name         TEXT NOT NULL,
  stores       TEXT,                             -- JSON array; NULL = any store
  max_level    TEXT NOT NULL DEFAULT 'owner' CHECK (max_level IN ('view','interact','admin','owner')),
  effects      TEXT NOT NULL DEFAULT 'write' CHECK (effects IN ('read','write','govern')),
  admin        INTEGER NOT NULL DEFAULT 0,
  can_delegate INTEGER NOT NULL DEFAULT 0,
  budget       INTEGER NOT NULL DEFAULT -1,      -- model tokens; -1 = no cap of its own
  spent        INTEGER NOT NULL DEFAULT 0,
  claims       TEXT,                             -- JSON object keyed by app id
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER,
  last_used_at INTEGER,
  revoked_at   INTEGER);

-- A secret or a pairing code names exactly one delegate.
CREATE UNIQUE INDEX delegates_secret ON delegates (holder_kind, holder_ref) WHERE holder_kind IN ('bearer', 'pairing');
CREATE INDEX delegates_subject ON delegates (subject);
CREATE INDEX delegates_parent ON delegates (parent);

-- Scopes map as access.ScopeLimits does: read -> effects read; read,write
-- -> write; write and admin -> govern; admin -> admin power. A token could
-- make narrower tokens, so a migrated one may delegate (a read-only one is
-- still refused delegate.new, a write verb). A token without scopes held
-- nothing; it moves revoked.
INSERT INTO delegates (id, parent, subject, issued_by, holder_kind, holder_ref, name, stores, max_level, effects,
                       admin, can_delegate, budget, spent, claims, created_at, expires_at, last_used_at, revoked_at)
SELECT id, NULL, person, person, 'bearer', hash, name, NULL, 'owner',
       CASE WHEN ' ' || scopes || ' ' LIKE '% write %' AND ' ' || scopes || ' ' LIKE '% admin %' THEN 'govern'
            WHEN ' ' || scopes || ' ' LIKE '% write %' THEN 'write'
            ELSE 'read' END,
       CASE WHEN ' ' || scopes || ' ' LIKE '% admin %' THEN 1 ELSE 0 END,
       1, -1, 0, NULL, created_at, expires_at, last_used_at,
       CASE WHEN trim(scopes) = '' THEN coalesce(revoked_at, created_at) ELSE revoked_at END
FROM tokens;

-- A device login now yields a delegate: delegate_id replaces token_id (a
-- token_id whose token is gone is dropped), secret_plain replaces
-- token_plain.
CREATE TABLE device_codes_new (
  device_hash  TEXT PRIMARY KEY,
  user_code    TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  scopes       TEXT NOT NULL,                    -- asked for; the approved ones once approved
  days         INTEGER NOT NULL,
  approved_by  TEXT,
  denied       INTEGER NOT NULL DEFAULT 0,
  delegate_id  TEXT REFERENCES delegates(id) ON DELETE CASCADE,
  secret_plain TEXT,                             -- handed out once, then cleared
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL);
INSERT INTO device_codes_new (device_hash, user_code, name, scopes, days, approved_by, denied, delegate_id, secret_plain, created_at, expires_at)
SELECT device_hash, user_code, name, scopes, days, approved_by, denied,
       CASE WHEN token_id IN (SELECT id FROM delegates) THEN token_id END,
       CASE WHEN token_id IN (SELECT id FROM delegates) THEN token_plain END,
       created_at, expires_at
FROM device_codes;
DROP TABLE device_codes;
ALTER TABLE device_codes_new RENAME TO device_codes;

DROP TABLE tokens;
