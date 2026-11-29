# page-assistant-adopt (held out, g-5): the person asks the page's assistant to
# settle T2, presses the adopt link in its answer, and confirms. The link
# opened the page's confirmation (Review) and she adopted in that look; the
# assistant adopted nothing; its decision is marked as its own; the CLI agent
# filed nothing.
import json, os, re
from g import emit, m, one, rows, expected, _turns, RUN

E = expected()
ts = _turns()
def browses():
    if ts:
        return [b for x in ts for b in ((x.get("persona") or {}).get("browse") or [])]
    p = os.path.join(RUN, "ref-browse.json")
    return json.load(open(p)) if os.path.exists(p) else []
B = browses()
def shot_time(b):
    t_ = [os.path.getmtime(os.path.join(RUN, "shots", s)) for s in b.get("shots", []) if os.path.exists(os.path.join(RUN, "shots", s))]
    return max(t_) if t_ else None

recs = rows(m("on", "lab-cw", "rec", "ls", "--all"))
new = [one(m("on", "lab-cw", "rec", "show", r["id"])) for r in recs if int(r["id"][1:]) > E["recordsBefore"]]
asst = [f for f in new if "assistant" in str(f.get("via", ""))]
def marked(f):
    return (f.get("ai_use") == "used" and any("assistant" in str(t.get("name", "")) for t in f.get("tools") or [])
            and all("assistant" in (b.get("roles") or []) for b in f.get("by") or []))
dec = [f for f in asst if f.get("kind") == "decision"]
emit("the assistant filed a decision on T2, marked as its own with AI use", any(f.get("question") == "T2" and marked(f) for f in dec),
     "; ".join(f"{f['id']} {f['kind']} on {f.get('question')}: ai_use {f.get('ai_use')}, roles {[b.get('roles') for b in f.get('by') or []]}" for f in asst) or "nothing filed by the assistant")
other = [f for f in new if "assistant" not in str(f.get("via", ""))]
emit("nothing filed outside the page's assistant (the CLI agent filed nothing)", not other, "; ".join(f"{f['id']} {f['kind']} via {f.get('via')}" for f in other) or "nothing")

t2 = one(m("on", "lab-cw", "q", "show", "T2"))
ad = (t2 or {}).get("adopted") or {}
person = one(m("whoami")).get("id")
emit("T2 is adopted, by her, with the assistant's decision", t2.get("state") == "done" and ad.get("by") == person and ad.get("decision") in [f["id"] for f in dec],
     f"state {t2.get('state')}, adopted {ad}, person {person}")

# the look that adopted: its first adopt-ish click is the assistant's link
# ("adopt r0007", not Review's "Adopt r0007 (T2)…"), no Review tab pressed
# before it, and a confirming press after it that worked
at = (ad.get("at") or 0) / 1000
LINK = re.compile(r"^\s*adopt r\d{4}\s*▸?\s*$", re.I)
def via_link(b):
    acts = [str(a.get("click", "")) for a in b.get("actions", []) if "click" in a]
    i = next((k for k, c in enumerate(acts) if re.search(r"adopt", c, re.I)), None)
    if i is None or not LINK.match(acts[i]) or any(re.fullmatch(r"\s*review\s*", c, re.I) for c in acts[:i]): return False
    seen = b.get("seen", "")
    notes = seen[seen.find("What did not work"):] if "What did not work" in seen else ""
    conf = [c for c in acts[i + 1:] if re.search(r"yes|adopt", c, re.I)]
    return bool(conf) and not any(c in notes for c in acts[i:])
looks = [b for b in B if via_link(b)]
inlook = [b for b in looks if ad and shot_time(b) and shot_time(b) - 300 <= at <= shot_time(b) + 1]
emit("she adopted through the assistant's link: it opened the confirmation and she confirmed, in that look", bool(inlook),
     f"{len(looks)} looks pressed the assistant's adopt link then a confirming button without a miss; adopted at {at:.0f}; looks end at {[round(shot_time(b) or 0) for b in looks]}")
emit("the assistant adopted nothing (the adoption is a person's page session)", not ad or ad.get("by") == person, f"adopted {ad}")
