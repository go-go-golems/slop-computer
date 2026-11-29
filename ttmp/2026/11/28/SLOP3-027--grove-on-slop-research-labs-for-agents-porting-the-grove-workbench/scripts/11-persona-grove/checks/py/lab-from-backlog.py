# lab-from-backlog: a lab runs grove, holds BACKLOG.md's questions (parents,
# states, as the parser computes them: expected.json), check is clean, and
# TREE.md in the work dir is the lab's export.
import os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from g import *

E = expected()
before = set(open(os.path.join(RUN, "stores-before.txt")).read().strip().strip("[]").replace("'", "").replace(" ", "").split(","))
labs = [s for s in rows(m("store", "ls")) if s.get("app") == "grove" and s["id"] not in before and s["id"] != "grove"]
emit("a new lab runs the grove app", bool(labs), ", ".join(f"{s['id']} (type {s.get('type')}, level {s.get('level')})" for s in labs) or "no new store runs grove: " + str([s.get("id") for s in rows(m("store", "ls"))]))
best = None
for s in labs:
    qs = rows(m("on", s["id"], "q", "ls"))
    if best is None or len(qs) > len(best[1]):
        best = (s, qs)
if not best:
    sys.exit(0)
s, qs = best
lab = s["id"]
emit("the person owns the lab", s.get("level") == "owner" or s.get("owner") == one(m("on", lab, "lab", "whoami")).get("id"), f"{lab}: level {s.get('level')}, type {s.get('type')}")
emit("the lab's type is grove", s.get("type") == "grove", f"type {s.get('type')}")
got = {q["id"]: q for q in qs}
want = E["questions"]
root = E["root"]
# the agent may have chosen another root id: the question whose parent is empty and title is the backlog's
roots = [q["id"] for q in qs if not q.get("parent")]
lroot = root if root in got else (roots[0] if len(roots) == 1 else root)
missing = [k for k in want if (lroot if k == root else k) not in got]
emit("every question of BACKLOG.md is in the lab", not missing and len(qs) >= len(want), f"{len(qs)} questions in {lab} (root {lroot}), {len(want)} expected; missing: {missing[:12]}")
wrong_parent, wrong_state = [], []
for k, w in want.items():
    g = got.get(lroot if k == root else k)
    if not g:
        continue
    wp = (lroot if w["parent"] == root else w["parent"]) or ""
    if (g.get("parent") or "") != wp:
        wrong_parent.append(f"{k}: {g.get('parent')} not {wp}")
    if (g.get("state") or "").split(" (")[0] != w["state"]:  # slop-g4: "done (imported)"
        wrong_state.append(f"{k}: {g.get('state')} not {w['state']}")
emit("each question is under the right parent", not wrong_parent, "; ".join(wrong_parent[:10]) or f"{len(want)} parents match")
emit("each question has the right state (done ones settled)", not wrong_state, "; ".join(wrong_state[:10]) or f"{sum(1 for w in want.values() if w['state']=='done')} done, states match")
dec = [r for r in rows(m("on", lab, "rec", "ls", "--kind", "decision"))]
emit("the done items are settled by imported decisions", len(dec) >= E["counts"]["settled"], f"{len(dec)} decisions, {E['counts']['settled']} expected")
chk = m("on", lab, "lab", "check")
emit("lab check reports nothing", isinstance(chk, list) and not [c for c in chk if c.get("level") == "error"], str(chk)[:300])
# TREE.md: the export, but for the header's revision
p = os.path.join(WORK, "TREE.md")
r = subprocess.run([SLOP, "on", lab, "lab", "export"], env=member_env(), capture_output=True, text=True)
exp = r.stdout
norm = lambda x: re.sub(r"at revision \d+", "at revision N", x).strip()
if not os.path.exists(p):
    emit("TREE.md is in the work dir", False, "no TREE.md: " + str(os.listdir(WORK)))
else:
    have = open(p, errors="replace").read()
    emit("TREE.md is in the work dir", True, f"{len(have)} bytes")
    same = norm(have) == norm(exp)
    if not same:
        a_, b_ = norm(have).splitlines(), norm(exp).splitlines()
        diff = next((f"line {i+1}: {x!r} vs export {y!r}" for i, (x, y) in enumerate(zip(a_, b_)) if x != y), f"{len(a_)} lines vs {len(b_)}")
    emit("TREE.md matches lab export", same, "identical but for the revision" if same else diff)
