-- A scenario dataset for measure.py: stores notes and wiki owned by olga, one case per row.
INSERT INTO people (id, kind, role, created_at, last_seen_at) VALUES
 ('usr_olga','user','member',1,1), ('usr_ada','user','admin',1,1), ('usr_bob','user','member',1,1),
 ('usr_cara','user','member',1,1), ('usr_dan','user','member',1,1), ('usr_eve','user','member',1,1),
 ('usr_fay','user','member',1,1), ('usr_gus','user','member',1,1), ('usr_ivy','user','member',1,1),
 ('usr_jo','user','disabled',1,1), ('usr_kim','user','member',1,1), ('usr_lu','user','member',1,1),
 ('usr_mo','user','member',1,1), ('usr_ned','user','member',1,1), ('usr_pat','user','member',1,1),
 ('usr_quinn','user','member',1,1), ('vis_1','guest','guest',1,1), ('vis_2','guest','guest',1,1);
INSERT INTO stores (id, owner, created_at) VALUES ('notes','usr_olga',1), ('wiki','usr_olga',1);
INSERT INTO grants (store, subject, level, via, created_by, created_at) VALUES
 ('notes','usr_bob','view','direct','usr_ada',1),       -- an admin's grant: counts
 ('notes','usr_cara','admin','direct','usr_olga',1),    -- the owner's: counts
 ('notes','usr_dan','interact','direct','usr_cara',1),  -- cara holds admin by the owner's grant: counts
 ('notes','usr_eve','view','direct','usr_dan',1),       -- dan holds interact only by cara's grant: O8 ignores it
 ('notes','usr_gus','view','direct','usr_fay',1),       -- fay, a demoted admin, holds nothing
 ('notes','usr_ivy','view','direct','usr_hal',1),       -- hal was removed
 ('notes','usr_kim','view','direct','usr_jo',1),        -- jo is disabled
 ('notes','usr_mo','interact','direct','usr_lu',1),     -- a cycle: lu and mo grant each other
 ('notes','usr_lu','interact','direct','usr_mo',1),
 ('notes','usr_ned','view','direct',NULL,1),            -- the kernel's: counts
 ('wiki','@member','view','direct','usr_olga',1),       -- the owner's group grant (another store)
 ('wiki','usr_quinn','view','direct','usr_pat',1),      -- pat holds view by the owner's @member: counts
 ('wiki','usr_bob','interact','direct','usr_pat',1),    -- but not interact: ignored
 ('notes','vis_1','view','lnk_owner','usr_olga',1),     -- by the owner's link: counts
 ('notes','vis_2','view','lnk_dan','usr_dan',1);        -- by dan's link: today counts, O8 ignores it
INSERT INTO links (id, store, level, token_hash, created_by, created_at) VALUES
 ('lnk_owner','notes','view','h1','usr_olga',1), ('lnk_dan','notes','view','h2','usr_dan',1);
