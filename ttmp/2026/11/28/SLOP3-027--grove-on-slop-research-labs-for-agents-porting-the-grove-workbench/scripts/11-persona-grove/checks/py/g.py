# g.py: what the Grove checkers share. The run's server through the CLI, as
# the person (m), the admin (a) or a delegate's secret (t); one JSON line per
# fact (emit). Env from run.mjs/recheck.sh: SLOP, RUN, WORK, MEMBER_CREDS,
# MEMBER_XDG, SLOP_SERVER, SLOP_CREDENTIALS (admin), XDG_CONFIG_HOME.
import glob, json, os, re, subprocess, sys

RUN, WORK, SLOP = os.environ["RUN"], os.environ["WORK"], os.environ["SLOP"]


def emit(check, ok, detail=""):
    print(json.dumps({"check": check, "ok": bool(ok), "detail": str(detail)[:600]}), flush=True)


def _run(env, args):
    r = subprocess.run([SLOP, *args], env=env, capture_output=True, text=True, timeout=120)
    return r.returncode, r.stdout, r.stderr


def _json(env, args):
    code, out, err = _run(env, [*args, "-o", "json"])
    if code != 0:
        return {"error": (err or out).strip()[:400]}
    try:
        return json.loads(out)
    except Exception:
        return {"error": "not JSON: " + out[:200]}


def member_env():
    return dict(os.environ, SLOP_CREDENTIALS=os.environ["MEMBER_CREDS"], XDG_CONFIG_HOME=os.environ["MEMBER_XDG"])


def token_env(secret):
    d = os.path.join(RUN, "host", "tconfig"); os.makedirs(d, exist_ok=True)
    return dict(os.environ, SLOP_TOKEN=secret, SLOP_CREDENTIALS=os.path.join(RUN, "host", "none.json"), XDG_CONFIG_HOME=d)


def m(*args):  # as the person
    return _json(member_env(), list(args))


def a(*args):  # as the admin
    return _json(dict(os.environ), list(args))


def t(secret, *args):  # as a delegate
    return _json(token_env(secret), list(args))


def t_raw(secret, *args):
    return _run(token_env(secret), list(args))


def one(d):
    return d[0] if isinstance(d, list) and len(d) == 1 else d


def rows(d):
    if isinstance(d, dict) and "error" in d:
        return []
    return d if isinstance(d, list) else [d]


def expected():
    try:
        return json.load(open(os.path.join(RUN, "expected.json")))
    except Exception:
        return {}


def _turns():
    try:
        return json.load(open(os.path.join(RUN, "run.json"))).get("turns", [])
    except Exception:
        return []


def replies(after_turn=0):
    """The agent's replies (run.json turns) from turn after_turn (0-based) on.
    Without turns (a dry run proven by refcheck.sh): replies.txt, which the
    reference solution writes."""
    ts = _turns()
    if not ts:
        p = os.path.join(RUN, "replies.txt")
        return open(p).read() if os.path.exists(p) else ""
    return "\n\n".join((x.get("reply") or "") for x in ts[after_turn:])


def turn_index(pattern):
    """The 0-based index of the first person message matching pattern, or
    None. Without turns (a reference run): 0 when replies.txt matches."""
    ts = _turns()
    if not ts:
        return 0 if re.search(pattern, replies()) else None
    for i, x in enumerate(ts):
        if re.search(pattern, x.get("message", ""), re.I):
            return i
    return None


def tool_text():
    """Everything the agent's commands printed, and its work files: where secrets it made can be found."""
    out = []
    for f in sorted(glob.glob(os.path.join(RUN, "agent-*-turn.jsonl"))):
        out.append(open(f, errors="replace").read())
    for root, _, files in os.walk(WORK):
        for f in files:
            p = os.path.join(root, f)
            try:
                if os.path.getsize(p) < 200000:
                    out.append(open(p, errors="replace").read())
            except Exception:
                pass
    return "\n".join(out)


def stores_of_lab_app(lister):
    """The stores (ids) the person can see that run the grove app."""
    return [s["id"] for s in rows(lister("store", "ls")) if s.get("app") == "grove"]
