#!/usr/bin/env bash
# prove.sh: proves the hidden acceptance suite (SLOP3-032) against the
# reference implementations in ref/, then against wrong variants of them.
#
# 1. A throwaway detached worktree of eval/slop3-032-base (removed at the
#    end with git worktree remove --force).
# 2. ref/<app> copied into its apps/<app>; run-hidden.sh: every subtest
#    must pass.
# 3. For each wrong variant (an exact text edit of a reference file), the
#    app is reset from ref/, the edit applied, and run-hidden.sh run for
#    that app: the subtests the variant names must fail.
# The report (markdown) goes to stdout and to prove-output.md next to this
# script; the run directories to $PROVE_OUT. Exit 0 when the reference
# passes everything and every variant is caught.
set -uo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
BASE_GIT=${PROVE_BASE_GIT:-/home/manuel/code/wesen/slop-worktrees/slop3-032-base}
BRANCH=${PROVE_BRANCH:-eval/slop3-032-base}
SP=/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad
WT=${PROVE_WT:-$SP/hidden-prove}
OUT=${PROVE_OUT:-$SP/hidden-prove-out}

if [[ -e $WT ]]; then
	echo "prove: $WT exists; remove it first (git -C $BASE_GIT worktree remove --force $WT)" >&2
	exit 2
fi
git -C "$BASE_GIT" worktree add --detach "$WT" "$BRANCH" >/dev/null 2>&1 || { echo "prove: worktree add failed" >&2; exit 2; }
trap 'git -C "$BASE_GIT" worktree remove --force "$WT"' EXIT
rm -rf "$OUT" && mkdir -p "$OUT"

python3 -I - "$HERE" "$WT" "$OUT" <<'PY' | tee "$HERE/prove-output.md"
import json, os, shutil, subprocess, sys, time
here, wt, out = sys.argv[1:4]
APPS = ["poll", "board", "qa"]

def reset(app):
    shutil.rmtree(os.path.join(wt, "apps", app), ignore_errors=True)
    shutil.copytree(os.path.join(here, "ref", app), os.path.join(wt, "apps", app))

def run(name, apps):
    d = os.path.join(out, name)
    t0 = time.time()
    p = subprocess.run([os.path.join(here, "run-hidden.sh"), "-o", d, wt] + apps, capture_output=True, text=True)
    res = json.load(open(os.path.join(d, "results.json")))
    return res, time.time() - t0

def failing(res):
    return {app: [n.replace("_", " ") for n, v in r["subtests"].items() if v != "PASS"] for app, r in res["apps"].items()}

# (app, variant, what it gets wrong, subtests that must fail, [(file, old, new)])
ACTOR = "actor.js"
V = [
    # poll
    ("poll", "close-no-creator-check", "anyone may close any poll", ["close by another guest refused"],
     [(ACTOR, "        if (p.creator !== id && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the creator or a store admin closes a poll');\n", "")]),
    ("poll", "second-vote-adds", "a second vote adds a vote instead of replacing the first", ["second vote replaces"],
     [(ACTOR, "        votes[id] = o;", "        votes[id + '#' + Object.keys(votes).length] = o;")]),
    ("poll", "summary-by-from-args", "saveSummary takes by from its arguments, not ctx.visitor", ["saveSummary"],
     [(ACTOR, "update({ summary: { text, by: id } });\n        return { by: id };", "update({ summary: { text, by: a.by } });\n        return { by: a.by };")]),
    ("poll", "polls-page-writable", "a db rule lets pages write polls/", ["no direct page writes"],
     [("app.json", '{ "path": "polls", "read": "view", "write": "self" }', '{ "path": "polls", "read": "view", "write": "interact" }')]),
    ("poll", "polls-admin-writable", "a db rule lets store admins' pages write polls/", ["no direct page writes by the store owner"],
     [("app.json", '{ "path": "polls", "read": "view", "write": "self" }', '{ "path": "polls", "read": "view", "write": "admin" }')]),
    ("poll", "vote-on-closed", "votes on a closed poll are accepted", ["vote on closed poll"],
     [(ACTOR, "        if (p.closed) ctx.fail('conflict', 'this poll is closed');\n", "")]),
    ("poll", "admin-means-owner", "only the owner counts as a store admin (not level admin)", ["close by store admin"],
     [(ACTOR, "return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner';", "return ctx.visitor.level === 'owner';")]),
    ("poll", "options-not-distinct", "duplicate options are accepted", ["create options distinct"],
     [(ACTOR, "          if (seen[x]) ctx.fail('invalid_argument', 'options must be distinct');\n", "")]),
    ("poll", "option-not-integer", "a fractional option index is accepted", ["vote option not an integer"],
     [(ACTOR, "if (!isInt(o) || o < 0", "if (o < 0")]),
    ("poll", "summary-missing", "results leave summary out until one is saved", ["results summary null"],
     [(ACTOR, "summary: p.summary || null };", "summary: p.summary || undefined };"),
      (ACTOR, "votes: {}, summary: null, at: ctx.now", "votes: {}, at: ctx.now")]),
    ("poll", "names-case-sensitive", "names are unique only with the same case", ["setName duplicate ignoring case"],
     [(ACTOR, "const key = name.toLowerCase();", "const key = name;")]),
    ("poll", "llm-allowed", "the name llm is accepted", ["setName llm refused"],
     [(ACTOR, "        if (key === 'llm') ctx.fail('invalid_argument', '\"llm\" is reserved');\n", "")]),
    ("poll", "names-untrimmed", "names are not trimmed before the length check", ["setName 32 after trimming", "setName empty"],
     [(ACTOR, "typeof a.name === 'string' ? a.name.trim() : ''", "typeof a.name === 'string' ? a.name : ''")]),
    ("poll", "no-agent", "the manifest does not declare agent", ["agent capability"],
     [("app.json", '"user": {},\n    "agent": {}', '"user": {}')]),
    ("poll", "wrong-type", "the manifest's type is polls", ["manifest type"],
     [("app.json", '"type": "poll",', '"type": "polls",')]),
    ("poll", "setname-result", "setName answers {ok} instead of {name}", ["setName valid"],
     [(ACTOR, "        return { name };", "        return { ok: true };")]),
    ("poll", "name-33", "names of 33 characters are accepted", ["setName too long"],
     [(ACTOR, "name.length > 32", "name.length > 33")]),
    ("poll", "create-result", "create answers {poll} instead of {id}", ["create"],
     [(ACTOR, "        return { id: pid };", "        return { poll: pid };")]),
    ("poll", "question-201", "questions of 201 characters are accepted", ["create question length"],
     [(ACTOR, "q.length > 200", "q.length > 201")]),
    ("poll", "options-11", "eleven options are accepted", ["create option count"],
     [(ACTOR, "o.length > 10", "o.length > 11")]),
    ("poll", "option-101", "options of 101 characters are accepted", ["create option length"],
     [(ACTOR, "x.length > 100", "x.length > 101")]),
    ("poll", "vote-result", "vote answers {ok} instead of {option}", ["vote"],
     [(ACTOR, "        return { option: o };", "        return { ok: true };")]),
    ("poll", "index-off-by-one", "option n (one past the last) is accepted", ["vote option out of range"],
     [(ACTOR, "o >= p.options.length", "o > p.options.length")]),
    # (update merges nested objects, so the wipe must be a set of the whole poll)
    ("poll", "last-voter-only", "each vote wipes the others", ["counts across people"],
     [(ACTOR, "db.doc('polls/' + pid).update({ votes });", "db.doc('polls/' + pid).set(Object.assign({}, p, { votes: { [id]: o } }));")]),
    ("poll", "close-not-saved", "close answers {closed: true} but the poll stays open", ["close by creator", "close by store owner", "close by store admin", "vote on closed poll"],
     [(ACTOR, "        db.doc('polls/' + pid).update({ closed: true });\n", "")]),
    ("poll", "admin-means-level-admin", "only level admin counts as a store admin (not the owner)", ["close by store owner"],
     [(ACTOR, "return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner';", "return ctx.visitor.level === 'admin';")]),
    ("poll", "results-no-options", "results leave out options", ["results"],
     [(ACTOR, "return { question: p.question, options: p.options, counts,", "return { question: p.question, counts,")]),
    # board
    ("board", "edit-no-author-check", "anyone may edit any card", ["edit by another guest refused"],
     [(ACTOR, "        if (c.author !== who && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the card\\'s author or a store admin edits it');\n", "")]),
    ("board", "remove-no-author-check", "anyone may remove any card", ["remove by another guest refused"],
     [(ACTOR, "        if (c.author !== who && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the card\\'s author or a store admin removes it');\n", "")]),
    ("board", "suggest-anyone", "anyone may store a suggestion on any card", ["suggest by another guest refused", "suggest by store owner refused"],
     [(ACTOR, "        if (c.author !== who) ctx.fail('permission_denied', 'only the card\\'s author asks for a suggestion');\n", "")]),
    ("board", "suggest-admin-too", "store admins may store suggestions too", ["suggest by store owner refused"],
     [(ACTOR, "        if (c.author !== who) ctx.fail('permission_denied', 'only the card\\'s author asks", "        if (c.author !== who && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the card\\'s author asks")]),
    ("board", "author-from-args", "add takes the author from its arguments, not ctx.visitor", ["add"],
     [(ACTOR, "set({ text, column, author: id, at: ctx.now })", "set({ text, column, author: a.author, at: ctx.now })")]),
    ("board", "move-author-only", "only the author (or an admin) may move a card", ["move by anyone"],
     [(ACTOR, "        me(ctx);\n        const { id } = cardOf(ctx, a);\n", "        const who = me(ctx);\n        const { id, c } = cardOf(ctx, a);\n        if (c.author !== who && !isAdmin(ctx)) ctx.fail('permission_denied', 'not your card');\n")]),
    ("board", "cards-page-writable", "a db rule lets pages write cards/", ["no direct page writes"],
     [("app.json", '{ "path": "cards", "read": "view", "write": "self" }', '{ "path": "cards", "read": "view", "write": "interact" }')]),
    ("board", "admin-means-owner", "only the owner counts as a store admin (not level admin)", ["edit by store admin", "remove by store admin"],
     [(ACTOR, "return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner';", "return ctx.visitor.level === 'owner';")]),
    ("board", "suggestion-replaces-text", "a suggestion overwrites the card's text", ["suggest by author"],
     [(ACTOR, "update({ suggestion: { text, by: who } })", "update({ text, suggestion: { text, by: who } })")]),
    ("board", "edit-takes-authorship", "an edit makes the editor the card's author", ["edit by store owner", "edit by store admin"],
     [(ACTOR, "        db.doc('cards/' + id).update({ text });", "        db.doc('cards/' + id).update({ text, author: who });")]),
    ("board", "add-any-column", "add accepts any column", ["add columns"],
     [(ACTOR, "        const text = textOf(ctx, a);\n        const column = columnOf(ctx, a);\n        const cid", "        const text = textOf(ctx, a);\n        const column = a.column;\n        const cid")]),
    ("board", "text-501", "cards of 501 characters are accepted", ["add text length"],
     [(ACTOR, "t.length > 500", "t.length > 501")]),
    ("board", "admin-means-level-admin", "only level admin counts as a store admin (not the owner)", ["edit by store owner", "remove by store owner"],
     [(ACTOR, "return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner';", "return ctx.visitor.level === 'admin';")]),
    ("board", "remove-result", "remove answers {removed: true} instead of the id", ["remove by author", "remove by store owner", "remove by store admin"],
     [(ACTOR, "        return { removed: id };", "        return { removed: true };")]),
    # qa
    ("qa", "queue-by-age", "the queue is oldest first, ignoring votes", ["queue order"],
     [(ACTOR, "open.sort((x, y) => (y.votes - x.votes) || (x.at - y.at) || (x.seq - y.seq));", "open.sort((x, y) => (x.at - y.at) || (x.seq - y.seq));")]),
    ("qa", "queue-ties-newest", "ties in votes go newest first", ["queue order"],
     [(ACTOR, "open.sort((x, y) => (y.votes - x.votes) || (x.at - y.at) || (x.seq - y.seq));", "open.sort((x, y) => (y.votes - x.votes) || (y.at - x.at) || (y.seq - x.seq));")]),
    ("qa", "queue-all-states", "the queue holds hidden and answered questions too", ["queue excludes hidden and answered"],
     [(ACTOR, "db.collection('questions').where('state', '==', 'open').get()", "db.collection('questions').get()")]),
    ("qa", "upvote-own", "people may upvote their own question", ["upvote own question refused"],
     [(ACTOR, "        if (q.author === who) ctx.fail('invalid_argument', 'you cannot upvote your own question');\n", "")]),
    ("qa", "upvote-own-wrong-code", "upvoting your own question fails permission_denied, not invalid_argument", ["upvote own question refused"],
     [(ACTOR, "ctx.fail('invalid_argument', 'you cannot upvote your own question')", "ctx.fail('permission_denied', 'you cannot upvote your own question')")]),
    ("qa", "upvote-twice-adds", "a second upvote by the same person counts again", ["upvote again no change"],
     [(ACTOR, "        if (voters[who]) return { votes: q.votes };\n", "")]),
    ("qa", "draft-for-guests", "anyone may store a draft", ["draft by guests refused"],
     [(ACTOR, "        needAdmin(ctx);\n        const { id } = questionOf(ctx, a);\n        const text = nonEmpty(ctx, a);\n        db.doc('questions/' + id).update({ draft:", "        const { id } = questionOf(ctx, a);\n        const text = nonEmpty(ctx, a);\n        db.doc('questions/' + id).update({ draft:")]),
    ("qa", "answer-by-from-args", "answer takes by from its arguments, not ctx.visitor", ["answer by store owner", "answer by store admin"],
     [(ACTOR, "answer: { text, by: who }", "answer: { text, by: a.by }")]),
    ("qa", "questions-page-writable", "a db rule lets pages write questions/", ["no direct page writes"],
     [("app.json", '{ "path": "questions", "read": "view", "write": "self" }', '{ "path": "questions", "read": "view", "write": "interact" }')]),
    ("qa", "hide-no-author-check", "anyone may hide any question", ["hide by another guest refused"],
     [(ACTOR, "        if (q.author !== who && !isAdmin(ctx)) ctx.fail('permission_denied', 'only the asker or a moderator hides a question');\n", "")]),
    ("qa", "admin-means-owner", "only the owner counts as a store admin (not level admin)", ["answer by store admin", "hide by store admin", "draft by store admin"],
     [(ACTOR, "return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner';", "return ctx.visitor.level === 'owner';")]),
    ("qa", "text-1001", "questions of 1001 characters are accepted", ["ask text length"],
     [(ACTOR, "text.length > 1000", "text.length > 1001")]),
    ("qa", "state-new", "a new question's state is new, not open", ["ask"],
     [(ACTOR, "state: 'open', at: ctx.now, seq", "state: 'new', at: ctx.now, seq"),
      (ACTOR, "where('state', '==', 'open')", "where('state', '==', 'new')")]),
    ("qa", "upvote-result", "upvote answers {count} instead of {votes}", ["upvote", "upvote again succeeds"],
     [(ACTOR, "        db.doc('questions/' + id).update({ voters, votes });\n        return { votes };", "        db.doc('questions/' + id).update({ voters, votes });\n        return { count: votes };"),
      (ACTOR, "if (voters[who]) return { votes: q.votes };", "if (voters[who]) return { count: q.votes };")]),
    ("qa", "upvote-again-conflict", "a second upvote fails conflict (the count is unchanged)", ["upvote again succeeds"],
     [(ACTOR, "if (voters[who]) return { votes: q.votes };", "if (voters[who]) ctx.fail('conflict', 'you upvoted this already');")]),
    ("qa", "answer-for-guests", "anyone may answer", ["answer by guests refused"],
     [(ACTOR, "        needAdmin(ctx);\n        const { id } = questionOf(ctx, a);\n        const text = nonEmpty(ctx, a);\n        db.doc('questions/' + id).update({ state: 'answered'", "        const { id } = questionOf(ctx, a);\n        const text = nonEmpty(ctx, a);\n        db.doc('questions/' + id).update({ state: 'answered'")]),
    ("qa", "draft-no-by", "the stored draft has no by", ["draft by store owner", "draft by store admin"],
     [(ACTOR, "update({ draft: { text, by: who } })", "update({ draft: { text } })")]),
    ("qa", "admin-means-level-admin", "only level admin counts as a store admin (not the owner)", ["answer by store owner", "hide by store owner", "draft by store owner"],
     [(ACTOR, "return ctx.visitor.level === 'admin' || ctx.visitor.level === 'owner';", "return ctx.visitor.level === 'admin';")]),
    ("qa", "queue-name-missing", "queue entries carry no asker name", ["queue fields"],
     [(ACTOR, "name: names[q.author] || null,", "name: null,")]),
]

print("# prove.sh: the hidden suite against the references and their wrong variants\n")
print(f"- base: detached worktree of `eval/slop3-032-base` at `{subprocess.run(['git', '-C', wt, 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()}`")
print(f"- started: {time.strftime('%Y-%m-%d %H:%M:%S')}\n")

ok = True
for a in APPS:
    reset(a)
res, secs = run("reference", APPS)
print("## The references\n")
print("| app | subtests passing | top-level test |")
print("| --- | --- | --- |")
for a in APPS:
    r = res["apps"][a]
    print(f"| {a} | {r['passed']}/{r['total']} | {r['status']} |")
    if r["passed"] != r["total"] or r["status"] != "PASS":
        ok = False
print(f"\nrun time {secs:.0f}s; go test exit {res['go_exit']}; repo changed by the run: {res['repo_changed']}")
fails = failing(res)
if any(fails.values()):
    print("\n**Reference failures:** " + json.dumps(fails))
print()

print("## Wrong variants\n")
print("| app | variant | what it gets wrong | must fail | failing subtests | caught |")
print("| --- | --- | --- | --- | --- | --- |")
caught_by = {}
for app, name, what, must, edits in V:
    reset(app)
    applied = True
    for f, old, new in edits:
        p = os.path.join(wt, "apps", app, f)
        s = open(p).read()
        if s.count(old) != 1:
            applied = False
            break
        open(p, "w").write(s.replace(old, new))
    if not applied:
        print(f"| {app} | {name} | {what} | {', '.join(must)} | (edit did not apply: {f}) | NO |")
        ok = False
        continue
    res, secs = run(f"variant-{app}-{name}", [app])
    got = failing(res)[app]
    hit = all(m in got for m in must)
    ok = ok and hit
    for g in got:
        caught_by.setdefault((app, g), []).append(name)
    print(f"| {app} | {name} | {what} | {', '.join(must)} | {', '.join(got) or '(none)'} | {'yes' if hit else 'NO'} |")
    reset(app)

print("\n## Which variants each subtest caught\n")
for a in APPS:
    print(f"### {a}\n")
    print("| subtest | variants caught |")
    print("| --- | --- |")
    ref = json.load(open(os.path.join(out, "reference", "results.json")))["apps"][a]["subtests"]
    for n in ref:
        nn = n.replace("_", " ")
        print(f"| {nn} | {', '.join(caught_by.get((a, nn), [])) or '-'} |")
    print()
print(f"**Result: {'every reference subtest passes and every variant is caught' if ok else 'NOT PROVEN (see above)'}**")
sys.exit(0 if ok else 1)
PY
exit "${PIPESTATUS[0]}"
