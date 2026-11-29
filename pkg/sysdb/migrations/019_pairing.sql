-- SLOP3-028 phase 7: pairing, and minting through an app. A delegate made
-- with holder 'pairing' keeps its code's hash in holder_ref until an agent
-- exchanges the code, once, for a bearer secret (holder 'bearer' from
-- then on); pair_expires_at is when the code stops working (ms), cleared
-- by the exchange. app is the app a person minted it through
-- (use('agents') in that app's actor), NULL when it was minted directly.
ALTER TABLE delegates ADD COLUMN pair_expires_at INTEGER;
ALTER TABLE delegates ADD COLUMN app TEXT;
CREATE INDEX delegates_app ON delegates (subject, app) WHERE app IS NOT NULL;
