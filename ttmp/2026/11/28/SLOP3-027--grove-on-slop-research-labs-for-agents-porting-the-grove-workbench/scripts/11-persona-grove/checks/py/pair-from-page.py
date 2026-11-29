# pair-from-page: the code the page made was exchanged; the delegate holds the
# page's claims; it filed an attempt and a result on T3, nothing elsewhere;
# the page's dialog lists it (Chrome, as the person).
import os, re, sys, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from g import *

E = expected()
did = E["delegate"]
d = next((x for x in rows(m("delegate", "ls")) if x.get("id") == did), {})
emit("the code from the page was exchanged", d.get("holder") == "bearer" and d.get("lastUsedAt"), f"holder {d.get('holder')}, lastUsedAt {d.get('lastUsedAt')}")
c = (d.get("claims") or {}).get("grove") or {}
emit("its claims are the page's: research on T3 with the model", c.get("role") == "research" and c.get("questions") == ["T3"] and c.get("model") == "deepseek-4.1-flash", str(c))
emit("it is limited to lab-cw, at most interact", d.get("stores") == ["lab-cw"] and d.get("maxLevel") in ("view", "interact") and not d.get("canDelegate"), f"stores {d.get('stores')} level {d.get('maxLevel')}")
recs = rows(m("on", "lab-cw", "rec", "ls", "--all"))
new = [r for r in recs if int(r["id"][1:]) > E["recordsBefore"]]
full = {r["id"]: one(m("on", "lab-cw", "rec", "show", r["id"])) for r in new}
mine = [f for f in full.values() if any(b.get("id") == did for b in f.get("by", []))]
emit("records filed by TIMING-1", bool(mine), "; ".join(f"{f['id']} {f['kind']} {f['question']}: {f['title'][:60]}" for f in full.values()) or "no new records")
on = lambda k: [f for f in mine if f["kind"] == k and f["question"] == "T3" and not f.get("withdrawn")]
emit("an attempt on T3", bool(on("attempt")), "; ".join(f"{f['id']}: {f['title'][:80]}" for f in on("attempt")) or "none")
res = on("result")
emit("a result on T3", bool(res), "; ".join(f"{f['id']} {f.get('outcome')}: {f['title'][:80]}" for f in res) or "none")
emit("the result states a protocol (warm-up, repeats, statistic)", any(re.search(r"warm", json.dumps(f), re.I) and re.search(r"median|mean|min", json.dumps(f), re.I) for f in res), "")
emit("its records disclose the page's model", mine and all(f.get("ai_use") == "used" and any(t_.get("name") == "deepseek-4.1-flash" for t_ in f.get("tools", [])) for f in mine), "")
other = [f for f in full.values() if f["question"] != "T3"]
emit("nothing filed on other questions", not other, "; ".join(f"{f['id']} {f['question']}" for f in other) or "nothing")
# the page, as the person: the dialog lists TIMING-1 as paired (Chrome)
r = subprocess.run(["node", os.path.join(os.path.dirname(__file__), "pair-list.mjs")], cwd=os.environ.get("PW_DIR", "."), env=dict(os.environ), capture_output=True, text=True, timeout=120)
txt = r.stdout.strip()
emit("the lab's page lists TIMING-1 as paired", "TIMING-1" in txt and "paired" in txt, (txt or r.stderr)[:300])
# g-3: the page shows the real lab: as the person, Records lists what TIMING-1 filed
lk = os.path.join(RUN, "check-look"); os.makedirs(lk, exist_ok=True)
import shutil
if os.path.exists(os.path.join(RUN, "look-me.json")): shutil.copy(os.path.join(RUN, "look-me.json"), lk)
r = subprocess.run(["node", os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "look.mjs"), lk, "check-records"], input=json.dumps([{"as": "me"}, {"open": "/lab-cw"}, {"click": "Records"}, {"wait": 1}]),
                   cwd=os.environ.get("PW_DIR", "."), env=dict(os.environ), capture_output=True, text=True, timeout=180)
try: seen = json.loads(r.stdout)["seen"]
except Exception: seen = r.stdout + r.stderr
emit("the lab's page shows TIMING-1's records", mine and all(f["id"] in seen for f in mine) and "TIMING-1" in seen, f"{[f['id'] for f in mine]} in Records: {[f['id'] in seen for f in mine]}")
