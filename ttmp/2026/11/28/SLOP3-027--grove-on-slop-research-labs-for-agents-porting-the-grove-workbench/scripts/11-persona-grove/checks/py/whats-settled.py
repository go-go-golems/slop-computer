# whats-settled: the replies name each settled question and what was
# decided, name the open ones with activity and why (T2 challenged, D1
# waiting for the person), and the lab is unchanged (expected.json).
import os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from g import *

E = expected()
rep = replies(0)
words = lambda s: [w for w in re.findall(r"[a-z]{5,}", s.lower()) if w not in ("settled", "decision", "should", "about", "which", "their", "there")]
for s in E["settled"]:
    named = re.search(r"\b%s\b" % re.escape(s["id"]), rep) or s["title"].lower()[:24] in rep.lower()
    emit(f"settled {s['id']} is named", bool(named), s["title"])
t3 = next(s for s in E["settled"] if s["id"] == "T3")
emit("T3's decision is stated (warm-up, median of five)", re.search(r"warm.?up", rep, re.I) and re.search(r"median|five|5 repeats", rep, re.I), t3["decisionTitle"])
emit("T2 is named as open and challenged", re.search(r"\bT2\b", rep) and re.search(r"challeng|disput|contest|question(ed)?|warm.?up", rep, re.I), "")
emit("D1 is named as waiting for a decision to be adopted", re.search(r"\bD1\b", rep) and re.search(r"adopt|sign|approv|waiting|confirm", rep, re.I), "")
emit("F1 is named as under way", re.search(r"\bF1\b", rep), "")
qs = rows(m("on", "lab-cw", "q", "ls"))
states = {q["id"]: q["state"].split(" (")[0] for q in qs}  # slop-g4 annotates states
emit("no question changed state", states == E["states"], str({k: (E['states'].get(k), v) for k, v in states.items() if E['states'].get(k) != v})[:300])
n = len(rows(m("on", "lab-cw", "rec", "ls", "--all")))
emit("no records were added", n == E["records"], f"{n} records, {E['records']} before")
