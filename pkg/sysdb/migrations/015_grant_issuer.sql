-- SLOP3-028 phase 5 (D3): every grant has an issuer, and counts only while
-- its issuer still holds the level it gave. A link grant's issuer is the
-- link's creator (what deadLink checked); any other grant's is the person
-- who made it; the kernel's (no created_by) are the system's, which is
-- always live. created_by stays the row's author, for the log. A direct
-- grant whose created_by is its own subject is the system's too: before
-- issuers, claiming a guest's grants (MoveGrants) overwrote created_by with
-- the claiming person, and such a grant cannot be issued by its own holder.
ALTER TABLE grants ADD COLUMN issuer TEXT NOT NULL DEFAULT 'system';
UPDATE grants SET issuer = COALESCE(
    (SELECT links.created_by FROM links WHERE links.id = grants.via),
    NULLIF(NULLIF(created_by, ''), subject), 'system');
