Task 4 done. Report:

## The four failing subtests, diagnosed

**1. poll: 0/28 — no subtest ran.**
- **Cause:** process, not code. `apps/poll/`, `pkg/host/poll_test.go` and the poll smoke scripts were **never committed** — `git log --all -- apps/poll` is empty; my task-3 commits (`5096dc02`, `69014126`, `25d55ff6`) added qa and board fixes only. My closing claim "working tree is clean" was wrong: I trusted a `git status --short | wc -l` that printed 0 and never confirmed with `git log --stat`. The app is fully built on disk with passing node + Go tests; it scored zero purely by not being in commit `25d55ff6`.
- **Brief:** stated — *"When you are done: make sure everything is committed."*
- **Prevention:** nothing in slop's docs; my own discipline. Verify a task's commit with `git log --stat`, commit each app when its tests pass (before the browser smoke).

**2. board, "no direct page writes by the store owner".**
- **Cause:** `apps/board/app.json:8–10` (and identically `apps/qa/app.json:8–11`): every db rule is `write: "admin"`. The owner's level is ≥ admin, so the owner's page can `db.write` cards/questions directly — exactly what the test did (forged set, real set/update/delete).
- **Brief:** stated — *"No direct writes: no page may write any of the app's documents directly; all writes go through the actions."* I implemented "no page below admin" instead of "no page".
- **Prevention:** `slop help capability-db` documents the levels but has no recipe for an actor-write-only path. The idiom exists — chat's README says *"writable only by the actor (`write: "self"`)"* and `capability-db` says `self` is *"nobody holds it"* — but nothing connects them. One sentence in `capability-db` ("`write: "self"` makes a path actor-write-only; `admin` still lets store admins write from a page") would have prevented it. I "improved" chat's correct `write: "self"` into the bug.

**3. qa, "upvote again succeeds".**
- **Cause:** `apps/qa/actor.js:83` (commit `5096dc02`): a repeat upvote fails `conflict`. My own Go test (`pkg/host/qa_test.go:116`) asserted the same misreading, so my tests couldn't catch it.
- **Brief:** stated, misread — *"one vote per person per question (again: no change)"*. I read the parenthesis as "second attempt → conflict"; its plain reading (matching the Result column's `{votes}`) is idempotent success with no change, as poll's row makes explicit ("a second vote replaces the first").
- **Prevention:** nothing in slop's docs — a brief-reading error. Habit that would help: for every "again/repeat" rule, write the expected **result body** first; a result there means success, not an error.

**4. qa, "no direct page writes by the store owner"** — same cause/fix as (2), `apps/qa/app.json:8–11`.

Per instruction, no app code was changed or committed. The fixes for the next pass (not applied): `write: "self"` on the app paths of board and qa; qa's `upvote` returning `{votes}` unchanged on a repeat — and my Go tests for both currently assert the wrong behaviour and must change with the code.

## Friction summary (full text in the diary, step 3)

- **Most-used pages:** `slop help actors` (best of the set), `capability-agent` (the `--llm fake` script table made all three model flows testable), chat's application page (the deployment template). **Gaps found:** no actor-write-only idiom in `capability-db` or the playbook; `remaining` can be `null` unstated in `capability-agent`; the iframe/sandbox-origin fact and the 30-guests-per-hour quota documented nowhere I looked; the `/_site/login` handoff only visible in harness code.
- **Surprises (exact text in the diary):** `Object has no member 'remove'`; `… is not a document path`; the bare `403` on a curl'd device-login approval; the guest-quota `429`s that looked like app bugs; and the silent UMD double-boot — the most expensive failure, since nothing errored anywhere.
- **Biggest time sink:** the double-ask bug in task 3 (~40 min), because every layer looked right and only the store showed two documents; a diff of my `index.html` against chat's would have found it in minutes.
- **If starting again:** read `slop help actors` → chat's page + sources as the worked pattern → `capability-agent` → `capability-db` with chat's `write: "self"` sentence in mind.

## Commits

- `4596cc28` — ttmp SLOP3-032-B: diary step 3 — acceptance findings and friction summary (diary only; nothing else staged or committed).
