-- SLOP3-028 phase 6: a delegate's budget is enforced. A model round holds
-- budget on every link of the caller's chain that has one (reserved, like
-- llm_usage.reserved_tokens), and settling the round moves what it used
-- into spent on each, in the same transaction as the subject's usage row.
-- llm_holds.delegates lists the links a hold reserved on (JSON array).
ALTER TABLE delegates ADD COLUMN reserved INTEGER NOT NULL DEFAULT 0;
ALTER TABLE llm_holds ADD COLUMN delegates TEXT;
