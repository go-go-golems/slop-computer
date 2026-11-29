-- SLOP3-028 phase 5 (D3, D9): share links become invitations. An invite
-- offers a level on one store; opening it gives the visitor (a new guest
-- when nobody is signed in) a grant via the invite, issued by the invite's
-- issuer, so it counts while the issuer holds the level and the invite is
-- live. A share link was exactly that, so every link moves here with its
-- id and secret hash; new invites get inv_ ids. email is recorded only
-- (nothing is sent); max_uses bounds the grants it may write (NULL: no
-- bound) and used counts them.
CREATE TABLE invites (
  id          TEXT PRIMARY KEY,
  store       TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  level       TEXT NOT NULL CHECK (level IN ('view','interact')),
  issuer      TEXT NOT NULL,
  secret_hash TEXT NOT NULL UNIQUE,
  email       TEXT,
  max_uses    INTEGER,
  used        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER,
  revoked_at  INTEGER);
INSERT INTO invites (id, store, level, issuer, secret_hash, email, max_uses, used, created_at, expires_at, revoked_at)
SELECT id, store, level, created_by, token_hash, NULL, NULL,
       (SELECT count(*) FROM grants g WHERE g.store = links.store AND g.via = links.id),
       created_at, expires_at, revoked_at
FROM links;
DROP TABLE links;
