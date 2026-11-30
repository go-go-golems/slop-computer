-- A preview keeps the credential it was asked with (SLOP3-028 §10.4), sealed
-- by identity, instead of only the person's id: serving it resumes that
-- credential, so a delegate's limits hold and an ended one serves nothing.
ALTER TABLE previews ADD COLUMN cred TEXT NOT NULL DEFAULT '';
