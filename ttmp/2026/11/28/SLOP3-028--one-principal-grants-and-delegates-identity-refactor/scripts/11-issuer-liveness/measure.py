#!/usr/bin/env python3
"""SLOP3-028 slice D, decision D3: which grants would stop counting under
issuer liveness?

Usage: python3 -I measure.py <system.db> [--now-ms N]

Read-only (opens the file with mode=ro; copy it first). Prints no secrets:
only store ids, person ids, levels and reasons.

The rule measured is the guide's 9.2 with O8's recommended recursion: a
grant counts only while its issuer holds at least the grant's level on the
store (the level a grant gives is at most admin), and an issuer is judged
by its non-grant sources (the owner column, @admin) plus the grants made
to it (or to a group it is in) whose own issuer is the store's owner or
system (an owner's grant counts there while the owner is not disabled).
A grant with created_by empty or 'system' is the system's (always live), and
so is a direct grant whose created_by is its own subject (before issuers,
MoveGrants overwrote created_by with the person claiming a guest's grants;
migration 015 maps those to 'system', slice E). A link
grant's issuer is the link's creator (today's deadLink), so link grants
are judged too and reported apart: today deadLink judges the creator
with every direct grant, the new rule only with owner-issued ones.
"""
import sqlite3
import sys
import time

LEVELS = {"none": 0, "view": 1, "interact": 2, "admin": 3, "owner": 4}
NAMES = {v: k for k, v in LEVELS.items()}


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    path = sys.argv[1]
    now = int(time.time() * 1000)
    if "--now-ms" in sys.argv:
        now = int(sys.argv[sys.argv.index("--now-ms") + 1])
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}

    people = {r["id"]: r for r in db.execute("SELECT id, kind, role FROM people")}
    stores = {r["id"]: r for r in db.execute("SELECT id, owner FROM stores")}
    links = {}
    if "links" in tables:
        links = {r["id"]: r for r in db.execute("SELECT id, store, level, created_by, expires_at, revoked_at FROM links")}
    subscribed = set()
    if "comps" in tables:
        subscribed |= {r[0] for r in db.execute("SELECT person FROM comps WHERE revoked_at IS NULL AND until > ?", (now,))}
    if "stripe_subscriptions" in tables:
        subscribed |= {r[0] for r in db.execute(
            "SELECT person FROM stripe_subscriptions WHERE status IN ('active','trialing','past_due') OR coalesce(access_until,0) > ?", (now,))}
    grants = [dict(r) for r in db.execute("SELECT store, subject, level, via, created_by FROM grants")]
    issuer_col = "issuer" in {r[1] for r in db.execute("PRAGMA table_info(grants)")}

    def audience(pid):
        p = people.get(pid)
        if p is None:
            return None
        if p["kind"] == "guest" or p["role"] in ("guest", "pending"):
            return "guest"
        if p["role"] == "disabled":
            return "none"
        if p["role"] == "admin":
            return "admin"
        return "subscriber" if pid in subscribed else "member"

    def groups(aud):
        ladder = ["guest", "member", "subscriber", "admin"]
        if aud not in ladder:
            return set()
        return {"@" + a for a in ladder[: ladder.index(aud) + 1]}

    def link_live(lid):
        l = links.get(lid)
        return l is not None and not l["revoked_at"] and (not l["expires_at"] or now < l["expires_at"])

    def issuer_of(g):
        if g["via"] != "direct" and g["via"] in links:
            return links[g["via"]]["created_by"] or "system"
        if not g["created_by"] or g["created_by"] == g["subject"]:
            return "system"  # self-made: a claimed guest grant (MoveGrants overwrote created_by); slice E
        return g["created_by"]

    def matches(subject, pid, aud):
        if subject.startswith("@"):
            return subject in ("@guest", "@member", "@subscriber") and subject in groups(aud)
        return subject == pid

    def owner_live(st):
        return audience(st["owner"]) not in (None, "none")

    def issuer_level(pid, st):
        """O8: non-grant sources, plus grants whose issuer is the owner or system."""
        aud = audience(pid)
        if aud is None:
            return 0, "missing"
        if aud == "none":
            return 0, "disabled"
        src, why = 0, []
        if st["owner"] == pid:
            src, why = 4, ["owner"]
        if aud == "admin":
            src = max(src, 3)
            why.append("@admin")
        for h in grants:
            if h["store"] != st["id"] or not matches(h["subject"], pid, aud):
                continue
            if h["via"] != "direct" and h["via"] in links and not link_live(h["via"]):
                continue
            iss = issuer_of(h)
            if iss == "system" or (iss == st["owner"] and owner_live(st)):
                l = min(LEVELS.get(h["level"], 0), 3)
                if l > src:
                    src = l
                why.append(f"grant {h['subject']} {h['level']} by {iss}")
        if aud == "guest":
            src = min(src, 2)
        return src, ", ".join(why) or "nothing"

    lost = {"direct": [], "link": []}
    counted = {"direct": 0, "link": 0}
    for g in grants:
        kind = "direct" if g["via"] == "direct" or g["via"] not in links else "link"
        st = stores.get(g["store"])
        if st is None:
            continue
        counted[kind] += 1
        if kind == "link" and not link_live(g["via"]):
            continue  # dead today already
        iss = issuer_of(g)
        if iss == "system":
            continue
        if iss == st["owner"]:
            if not owner_live(st):
                lost[kind].append((g["store"], g["subject"], g["level"], g["via"], iss, "the owner is disabled or gone"))
            continue
        need = min(LEVELS.get(g["level"], 0), 3)
        have, why = issuer_level(iss, st)
        if have < need:
            reason = {"missing": "issuer missing", "disabled": "issuer disabled"}.get(why, f"issuer holds {NAMES[have]} ({why})")
            lost[kind].append((g["store"], g["subject"], g["level"], g["via"], iss, reason))

    print(f"system.db: {path}")
    print(f"people {len(people)}, stores {len(stores)}, links {len(links)}, grants {len(grants)} "
          f"(direct {counted['direct']}, link {counted['link']}); grants.issuer column: {'yes' if issuer_col else 'no'}")
    for kind in ("direct", "link"):
        print(f"{kind} grants that would stop counting: {len(lost[kind])}")
        for row in lost[kind]:
            print("  store %s subject %s level %s via %s issuer %s: %s" % row)


if __name__ == "__main__":
    main()
