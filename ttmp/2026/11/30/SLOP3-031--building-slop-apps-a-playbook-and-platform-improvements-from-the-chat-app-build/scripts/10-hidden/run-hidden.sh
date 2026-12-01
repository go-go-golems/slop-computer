#!/usr/bin/env bash
# run-hidden.sh [-o <out-dir>] <repo-dir> [app…]
#
# Runs the hidden acceptance suite (SLOP3-032) on a slop-computer checkout:
# copies the test files into <repo-dir>/pkg/host/ as zz_eval_*_test.go, runs
#   GOWORK=off go test -tags sqlite_fts5 -count=1 -run '^TestEval(Poll|Board|QA)$' -v -json ./pkg/host
# there, and writes to <out-dir> (default ./hidden-results):
#   go-test.json     the raw test2json events
#   go-test-v.txt    the -v output
#   results.json     PASS / FAIL / NOT RUN per subtest, per app
#   results.md       the same as tables, with every failing subtest's output
# The copied files are removed on exit, whatever happens; nothing else in
# <repo-dir> is changed (its git status is compared before and after).
# apps: poll, board, qa (default: all three). Exit 0 when every subtest
# passed, 1 when any failed or did not run, 2 on a usage or setup error.
set -uo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
OUT=$PWD/hidden-results
if [[ ${1:-} == -o ]]; then
	OUT=${2:?-o needs a directory}
	shift 2
fi
REPO=${1:?usage: run-hidden.sh [-o out-dir] <repo-dir> [poll|board|qa…]}
shift
APPS=("$@")
[[ ${#APPS[@]} -eq 0 ]] && APPS=(poll board qa)

REPO=$(cd "$REPO" && pwd) || exit 2
[[ -d $REPO/pkg/host ]] || { echo "run-hidden: $REPO/pkg/host does not exist" >&2; exit 2; }
mkdir -p "$OUT" && OUT=$(cd "$OUT" && pwd) || exit 2

declare -A TESTNAME=([poll]=TestEvalPoll [board]=TestEvalBoard [qa]=TestEvalQA)
names=()
for a in "${APPS[@]}"; do
	[[ -n ${TESTNAME[$a]:-} ]] || { echo "run-hidden: unknown app $a (poll, board, qa)" >&2; exit 2; }
	names+=("${TESTNAME[$a]#TestEval}")
done
RUN="^TestEval($(IFS='|'; echo "${names[*]}"))\$"

# The files this run copies in; refuse to overwrite anything already there.
declare -A COPY=([eval_common_test.go]=zz_eval_common_test.go)
for a in "${APPS[@]}"; do COPY[${a}_eval_test.go]=zz_eval_${a}_test.go; done
for src in "${!COPY[@]}"; do
	if [[ -e $REPO/pkg/host/${COPY[$src]} ]]; then
		echo "run-hidden: $REPO/pkg/host/${COPY[$src]} already exists; remove it first" >&2
		exit 2
	fi
done

COPIED=()
cleanup() {
	for f in "${COPIED[@]}"; do rm -f "$f"; done
}
trap cleanup EXIT INT TERM

STATUS_BEFORE=$(git -C "$REPO" status --porcelain 2>/dev/null)
for src in "${!COPY[@]}"; do
	dst=$REPO/pkg/host/${COPY[$src]}
	cp "$HERE/$src" "$dst" || exit 2
	COPIED+=("$dst")
done

echo "run-hidden: $REPO ($(git -C "$REPO" rev-parse --short HEAD 2>/dev/null)), apps: ${APPS[*]}, -run '$RUN'" >&2
(cd "$REPO" && GOWORK=off go test -tags sqlite_fts5 -count=1 -timeout 20m -run "$RUN" -v -json ./pkg/host) >"$OUT/go-test.json" 2>"$OUT/go-test.stderr"
GO_EXIT=$?

cleanup
COPIED=()
STATUS_AFTER=$(git -C "$REPO" status --porcelain 2>/dev/null)
REPO_CHANGED=false
[[ $STATUS_BEFORE != "$STATUS_AFTER" ]] && REPO_CHANGED=true

# Report. The expected subtests are the t.Run names in the test files
# (go test writes their spaces as underscores).
python3 -I - "$OUT" "$HERE" "$REPO" "$GO_EXIT" "$REPO_CHANGED" "${APPS[@]}" <<'PY'
import json, os, re, subprocess, sys
out, here, repo, go_exit, repo_changed = sys.argv[1:6]
apps = sys.argv[6:]
TEST = {"poll": "TestEvalPoll", "board": "TestEvalBoard", "qa": "TestEvalQA"}
run_re = re.compile(r't\.Run\("([^"]+)"')

def names(path):
    return [m.group(1).replace(" ", "_") for m in run_re.finditer(open(path).read())]

common = names(os.path.join(here, "eval_common_test.go"))

status, output, text = {}, {}, []
build_fail_event = False
with open(os.path.join(out, "go-test.json"), errors="replace") as f:
    for line in f:
        line = line.strip()
        if not line.startswith("{"):
            text.append(line + "\n")
            continue
        try:
            e = json.loads(line)
        except ValueError:
            text.append(line + "\n")
            continue
        t, a = e.get("Test"), e.get("Action")
        if a == "build-fail":
            build_fail_event = True
        if a == "build-output":
            text.append(e.get("Output", ""))
        elif a == "output":
            text.append(e.get("Output", ""))
            if t:
                output.setdefault(t, []).append(e.get("Output", ""))
        elif t and a in ("pass", "fail", "skip"):
            status[t] = a.upper()
with open(os.path.join(out, "go-test-v.txt"), "w") as f:
    f.write("".join(text))
stderr = open(os.path.join(out, "go-test.stderr"), errors="replace").read()
build_failed = build_fail_event or "[build failed]" in "".join(text) or "[setup failed]" in "".join(text) or (int(go_exit) != 0 and not status)

try:
    head = subprocess.run(["git", "-C", repo, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
except Exception:
    head = ""
res = {"repo": repo, "head": head, "go_exit": int(go_exit), "build_failed": build_failed,
       "repo_changed": repo_changed == "true", "apps": {}}
md = [f"# Hidden acceptance results\n", f"- repo: `{repo}` at `{head}`",
      f"- go test exit: {go_exit}" + (" (build failed: see go-test-v.txt)" if build_failed else ""),
      f"- repo changed by the run: {repo_changed}", ""]
all_pass = not build_failed
for app in apps:
    top = TEST[app]
    expected = common + names(os.path.join(here, f"{app}_eval_test.go"))
    subs = {}
    for n in expected:
        subs[n] = status.get(f"{top}/{n}", "NOT RUN")
    # Subtests that ran but are not in the list (should not happen).
    for t in status:
        if t.startswith(top + "/") and t[len(top) + 1:] not in subs:
            subs[t[len(top) + 1:]] = status[t]
    passed = sum(1 for v in subs.values() if v == "PASS")
    top_status = status.get(top, "NOT RUN")
    res["apps"][app] = {"test": top, "status": top_status, "passed": passed, "total": len(subs), "subtests": subs}
    if passed != len(subs) or top_status != "PASS":
        all_pass = False
    md.append(f"## {app}: {passed}/{len(subs)} subtests pass ({top} {top_status})\n")
    md.append("| subtest | result |")
    md.append("| --- | --- |")
    for n, v in subs.items():
        md.append(f"| {n.replace('_', ' ')} | {v} |")
    md.append("")
    if top_status != "PASS":
        setup = [l for l in output.get(top, []) if not l.startswith("=== ") and "--- " not in l]
        if setup and all(v == "NOT RUN" for v in subs.values()):
            md.append("Setup output:\n\n```\n" + "".join(setup)[-4000:] + "```\n")
    for n, v in subs.items():
        if v == "FAIL":
            lines = [l for l in output.get(f"{top}/{n}", []) if not l.lstrip().startswith(("=== RUN", "--- FAIL", "--- PASS"))]
            md.append(f"### {app}: {n.replace('_', ' ')}\n\n```\n" + "".join(lines)[-4000:] + "```\n")
if build_failed:
    md.append("## Build output\n\n```\n" + ("".join(text) + stderr)[-6000:] + "```\n")
res["all_pass"] = all_pass
json.dump(res, open(os.path.join(out, "results.json"), "w"), indent=2)
open(os.path.join(out, "results.md"), "w").write("\n".join(md) + "\n")
for app, r in res["apps"].items():
    print(f"{app}: {r['passed']}/{r['total']} ({r['status']})")
sys.exit(0 if all_pass else 1)
PY
REPORT_EXIT=$?
echo "run-hidden: wrote $OUT/{go-test-v.txt,results.json,results.md}" >&2
[[ $REPO_CHANGED == true ]] && echo "run-hidden: WARNING: git status of $REPO changed during the run" >&2
exit $REPORT_EXIT
