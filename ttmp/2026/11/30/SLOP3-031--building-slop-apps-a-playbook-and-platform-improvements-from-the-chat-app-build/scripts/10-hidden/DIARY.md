# Diary: the hidden acceptance suite for SLOP3-032 (poll, board, qa)

Hidden material: not for the experiment's agents. Nothing here is committed
by me; the coordinator commits the directory after the evaluation.

## Step 1: Read the briefs, the method and the base; decide how the suite calls the apps

I read the four briefs, sections 3–5 of the comparison playbook, and the
base worktree (`eval/slop3-032-base` at `4e65125`, read-only) to find out how
a test can drive an app the way the brief describes it: guests through
their pages, the store admin through `slop call`, documents read by the
admin. The result was a set of decisions, below, before any code.

### Prompt Context
**User prompt (verbatim):** (the coordinator's task)

> Write the hidden acceptance suite for an experiment in which four coding agents each build three slop apps (a poll, a shared board, a Q&A queue) from fixed briefs. You write the tests against the briefs alone, before any implementation exists, and prove each test against your own small reference implementation. The agents must never see any of this.
>
> ## Read first
> - The briefs (the specification): /home/manuel/code/wesen/slop-computer/ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/08-briefs/{common-interface.md,poll.md,board.md,qa.md}. Every assertion must follow from them; do not assert anything a brief leaves free (data layout beyond named fields, UI, how the model is called, extra fields, extra actions).
> - The method (sections 3-5 especially): /home/manuel/code/wesen/go-go-golems/go-go-parc/Research/playbooks/agents/PLAYBOOK - Comparing Coding-Agent Configurations on the Same Design-and-Implement Tasks.md — "Every test program must be valid under the brief", "every test must exercise the rule it names", "if every implementation fails the same test, suspect the reference first".
> - The codebase at the experiment's base revision, read-only: the git worktree /home/manuel/code/wesen/slop-worktrees/slop3-032-base (branch eval/slop3-032-base). Do NOT modify or commit in it. Study pkg/host/chat_test.go (TestChatApp: pushing an app with appDir, store.new, mount.set, policy.set, llm.set, invite.new, openView as invited guests, rpc "slop.call" with action/args, reading error codes), pkg/host/harness_test.go (newHarness, tokenFor, h.call, h.push, appDir, h.site, openView, rpc), and how a direct page db write is attempted and refused in TestChatApp. Find how the platform admin (store owner) calls an action (the CLI verb behind `slop call <store> <action> '<json>'`) and how to read a document as admin (docs.get).
> - apps/chat in that worktree is an example of the patterns (actor-only writes with `write: "self"`, `ctx.visitor`), useful for your reference implementations.
>
> ## Write
> In /home/manuel/code/wesen/slop-computer/ttmp/2026/11/30/SLOP3-031--building-slop-apps-a-playbook-and-platform-improvements-from-the-chat-app-build/scripts/10-hidden/ (create it; do NOT git add or commit anything there — the coordinator commits it after the evaluation):
> 1. `poll_eval_test.go`, `board_eval_test.go`, `qa_eval_test.go`: `package host` test files, each one top-level test (`TestEvalPoll`, `TestEvalBoard`, `TestEvalQA`) that sets up the app through the platform (push `apps/<name>` from the repo via appDir, store, mount, invite with interact, `policy set <app> sample @guest on`, `llm set @guest on`), opens two or three invited guests, and then checks each rule of the brief in its own `t.Run("<short rule name>", …)` subtest, so one failure does not hide others and the results can be counted per rule. Subtests should not depend on each other's side effects where avoidable (set up their own polls/cards/questions). Cover, for each app: the manifest declares `agent` (the guest's view is granted agent with the policy on); setName (valid, too long, empty, duplicate ignoring case → conflict, `llm` → invalid_argument); every action's happy path with the exact result shape the brief gives; every input bound in the brief; every permission rule (other guest → permission_denied; store admin allowed where the brief says); the state rules (poll: one vote per person replaces, vote on closed → conflict, counts/total correct across guests; board: move by anyone, suggest only author and suggestion.by recorded on the card doc; qa: upvote once, own question → invalid_argument, queue order votes desc then oldest, hidden/answered not in queue, draft/answer admins only); attribution fields (`by`, `author` equal the caller's visitor id); and "no direct writes" (a guest page's direct db write to `polls/x`, `cards/x`, `questions/x` is refused). Use error-code checks exactly as the brief names them. Where the brief says "at least the fields", read the document as admin and check only those fields.
> 2. `ref/poll/`, `ref/board/`, `ref/qa/`: minimal reference implementations (app.json, actor.js, a trivial index.html) that follow the briefs, written by you to prove the tests.
> 3. `run-hidden.sh <repo-dir> [app…]`: copies the three test files into `<repo-dir>/pkg/host/` as `zz_eval_<app>_test.go`, runs `GOWORK=off go test -tags sqlite_fts5 -count=1 -run 'TestEval(Poll|Board|QA)' -v ./pkg/host` there, writes the `-v` output and a per-subtest PASS/FAIL table (JSON and markdown) to a given output dir, then removes the copied files (always, even on failure). It must not otherwise change `<repo-dir>`.
> 4. `prove.sh`: makes a throwaway copy of the base (a detached `git worktree add` of eval/slop3-032-base under /tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/hidden-prove, removed afterwards with `git worktree remove --force`), copies `ref/<app>` into its `apps/<app>`, runs run-hidden.sh: every subtest must pass. Then for each app at least three "wrong variants" (e.g. no author check on edit/close, a second vote adds instead of replacing, `by` taken from args instead of ctx.visitor, page writes allowed by a rule, queue order wrong) applied to the reference (sed/patch on the copy) must each make the matching subtest fail. Save prove.sh's output as `prove-output.md`.
> 5. `README.md`: what each file is, the rule → subtest table per app (which brief sentence each subtest checks), and how to run it on an agent's clone.
>
> ## Rules
> - Write the tests from the briefs before looking at any agent's work; there is none yet, and you must not look at /home/manuel/code/wesen/slop-worktrees/slop3-032-[A-D] or anything under slop3-032-runs.
> - Keep test workers light; do not run the full suite repeatedly (run only TestEval*). Stop every process you start.
> - If the brief is ambiguous or untestable for a rule, do not guess: list it in README.md under "Ambiguities" and leave that rule out (or test only the unambiguous part). The coordinator may fix the brief.
> - Do not fix the same failing error more than twice in a row; stop and report.
> - Keep a short diary (diary skill, investigation format) as `10-hidden/DIARY.md` (not a docmgr doc), with exact failures and the prove results.
>
> ## Return
> The files, the rule→subtest counts per app, the prove results (all reference subtests pass; which variants each subtest caught), and every ambiguity you found in the briefs.

**Assistant interpretation:** Write a brief-only acceptance suite (Go subtests in `pkg/host`), references that prove it, a runner for agents' clones, a prover with wrong variants, and a README with the rule table and the ambiguities.
**Inferred user intent:** An objective, per-rule score of each agent's three apps that no configuration can game, with every test shown both satisfiable and sensitive.
**Commit (code):** none (the coordinator commits after the evaluation).

### What I did
- Read `08-briefs/*.md`, playbook sections 3–5, 8, 12; in the base: `pkg/host/chat_test.go`, `harness_test.go`, `apps/chat/{app.json,actor.js}`, `pkg/doc/topics/{21-capability-db,31-capability-agent,40-actors}.md`.
- Found the CLI verb: `slop call` is `actor.call` (`cmd/slop/cmds/extra.go` `callCmd`; `pkg/commands/actors.go`); its visitor is `VisitorOf(caller)`: `ctx.visitor.id` is the person's `usr_…` id, `level` their level on the store (`pkg/actor/manager.go:410`).
- Found a visitor id source independent of the app: `GET /_site/me` on the live host with the guest's cookie returns `{id: "vis_…"}` (`pkg/doors/pages/live.go:224`). The admin's id comes from `whoami`.
- `store.new` without `type` takes the manifest's type, and `store.ls` reports it (`pkg/commands/stores.go`), so "the manifest's type" is checkable through the platform.
- Invites give only `view`/`interact`; a store admin who is not the owner is a second person with `grant.set … level admin`.

### Why
- Two kinds of store admin (owner = platform admin, and a plain person with level `admin`) separate implementations that check `level === 'owner'`, `level === 'admin'` or the platform-admin audience from those that follow "admin or owner".
- Subtests must not call `h.call`/`h.fail`: they fail the harness's parent `t`, which from a subtest goroutine aborts the whole test. The suite's helpers take the subtest's `t` and use `api(t, …)` and `rpc`.

### What worked
- Every needed operation exists at the base revision; no platform change is needed.

### What didn't work
- No failures in this step.

### What I learned
- `db.write` with rule `write: "self"` is refused for every page, the owner's included; the owner meets every other level (`21-capability-db.md`).

### What was tricky to build
- Nothing yet; the parent-`t` trap above shaped the helpers.

### What warrants a second pair of eyes
- That `/_site/me`'s id equals the actor's `ctx.visitor.id` for a guest: confirmed later by the reference passing the attribution checks.

### What should be done in the future
- N/A.

### Code review instructions
- `eval_common_test.go`: `hevSetup`, `try`, `doc`, `hevCommonRules`.

### Technical details
- Callers: guests through `rpc(g, v, "slop.call", {action, args})`; owner and store admin through `api(t, h, tok, "actor.call", {store, action, args})`; documents through `docs.get` as the owner.

## Step 2: References and the three suites; the references pass at once

I wrote the three references (`ref/<app>/{app.json,actor.js,index.html}`,
every collection `write: "self"`, attribution from `ctx.visitor.id`, store
admin = level `admin` or `owner`) and the suites, one `t.Run` per rule, every
helper prefixed `hev` so an agent's own helpers cannot collide, and a shared
file for the rules all three briefs share. `run-hidden.sh` runs `go test -v
-json`, rebuilds the `-v` text, and tabulates every expected subtest (the
`t.Run` names grepped from the files) as PASS, FAIL or NOT RUN.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** items 1–3 of the task.
**Inferred user intent:** see Step 1.
**Commit (code):** none.

### What I did
- A throwaway detached worktree of the base at `…/scratchpad/hidden-prove` with `ref/*` copied into `apps/`.
- `run-hidden.sh -o …/try1 …/hidden-prove poll`, then all three apps.

### Why
- `-json` gives structured pass/fail per subtest; the `-v` text is the concatenated `Output` fields, so nothing is lost.

### What worked
- `poll: 27/27 (PASS)` on the first run, 9.3 s wall time including the build; then `poll 27/27, board 25/25, qa 27/27`. `repo changed by the run: false`.

### What didn't work
- `gofmt -l` flagged `qa_eval_test.go` (map literal alignment); `gofmt -w` fixed it.
- The first board file had `t.Run("edit by store "+who, …)` in a loop; the runner's name grep (`t\.Run\("([^"]+)"`) cannot see such names, so I unrolled them into literal names.

### What I learned
- A whole app's suite runs in about 0.3 s once built.

### What was tricky to build
- Everything a subtest asserts had to be derivable from the brief: where the brief says "at least the fields", `hevHas` checks only those fields of a sub-object; `hevSame` compares as JSON so `1` and `1.0` agree.

### What warrants a second pair of eyes
- Passing at once proves satisfiability, not sensitivity: Step 3.

### What should be done in the future
- N/A.

### Code review instructions
- `poll_eval_test.go`, `board_eval_test.go`, `qa_eval_test.go`; `run-hidden.sh`'s Python report.

### Technical details
- Room per app: `store new <app>`, push, `store new <app>-room --app <app>` (no type), `mount set`, `policy set <app> sample @guest on`, `llm set @guest on`, `invite new --level interact`; guests Ann, Ben, Cat (named at setup), Dee, Eve (unnamed, for setName).

## Step 3: prove.sh and the wrong variants; two variants were wrong, not the suite

`prove.sh` makes the detached worktree, runs the references, then applies
each wrong variant as an exact text edit (refusing an edit whose old text
does not occur exactly once) and checks that the subtests it names fail. The
first run (35 variants) caught all. I then added a variant for every
subtest no variant had touched, and two of the new ones misbehaved.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** item 4 of the task, and the playbook's "every test must exercise the rule it names".
**Inferred user intent:** see Step 1.
**Commit (code):** none.

### What I did
- Run 1: 35 variants (12 poll, 11 board, 12 qa): all caught, 1:40 total.
- Run 2: 59 variants. One not caught; one failed everything.

### Why
- A subtest that no variant can fail has not been shown to test anything.

### What worked
- After the two fixes below, all 59 were caught (run 3, 2:44).

### What didn't work
- `poll last-voter-only` ("each vote wipes the others", edit `const votes = Object.assign({}, p.votes || {});` → `const votes = {};`) was **not caught**: `| poll | last-voter-only | each vote wipes the others | counts across people | (none) | NO |`. Cause: the platform's `update({ votes })` merges nested objects, so the edited actor still kept everyone's votes; the variant was ineffective, not the test. Fix: the variant now replaces the whole poll with `.set(Object.assign({}, p, { votes: { [id]: o } }))`; caught.
- `poll no-agent` (drop `"agent"` from app.json) failed **every** subtest (0/27, all NOT RUN). Setup output: `zz_eval_poll_test.go:13: policy.set map[app:poll audience:@guest capability:sample value:on]: 400 map[error:map[code:invalid_argument message:poll does not declare sample, so it cannot be turned on]]`. A missing `agent` would have zeroed an agent's whole app. Fix: setup records the `policy.set` error instead of failing, and the "agent capability" subtest reports it; now only that subtest fails.

### What I learned
- `db.doc().update()` merges maps key by key; a reference that stores per-person votes as a map gets "replace" for free, and a test variant must use `set` to wipe.
- `policy.set … sample` is refused for an app that declares neither `sample` nor `agent`.

### What was tricky to build
- Telling an ineffective variant from a blind test: I read the variant's run (`results.md` showed `counts [1,2,1]` still correct), then the platform's update semantics explained it.

### What warrants a second pair of eyes
- Setup steps that can still fail the whole suite: the push of `apps/<app>`, a guest opening the invite, the owner's site sign-in. All are platform steps an app cannot avoid.

### What should be done in the future
- N/A.

### Code review instructions
- `prove.sh` (the `V` list), `prove-output.md`.

### Technical details
- Each variant run takes about 3 s (the test binary is cached).

## Step 4: Robustness against valid designs, and the owner's page

Before freezing, I went through every assertion again asking "is a design
that differs here still valid under the brief?", and hardened the suite
where the answer was yes.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the playbook's "every test program must be valid under the brief".
**Inferred user intent:** see Step 1.
**Commit (code):** none.

### What I did
- **Rate limits:** the chat app the agents study limits messages per minute; an app may limit polls, cards or questions per person, which the brief does not forbid. Ann made about 25 items per app. Roles now rotate over Ann, Ben and Cat per subtest (`r.trio()`), under ten per person; the README says a `resource_exhausted` failure is a suite problem.
- **Push like `slop push`:** `hevAppFiles` skips dot files and directories and non-regular files and sends bytes as base64 (`pkg/client/folder.go` `ReadDir`), so a binary file or a `.DS_Store` in an agent's app does not break the push.
- **Repeated upvote:** split into "upvote again no change" (count only, unambiguous) and "upvote again succeeds" (the reading of "(again: no change)" as success); a new variant `upvote-again-conflict` fails only the second.
- **No page writes, the owner's included:** the owner signs in on the live host at setup and opens the room; "no direct page writes by the store owner" repeats the four writes from that page. Variant `polls-admin-writable` (`write: "admin"`) is caught by it and not by the guest subtest.
- **Names before acting:** every caller gets a name before any other action, so a design that requires one passes.
- **run-hidden.sh edge cases**, on a dev worktree: a broken agent test file (`agent_broken_test.go: expected ')', found '{'`) gives `build_failed: true`, 0/27 NOT RUN, the build output in `results.md`, exit 1, and no `zz_eval_*` left; a missing `apps/qa` gives `Setup output: apps/qa: lstat ../../apps/qa: no such file or directory`; an existing `zz_eval_poll_test.go` makes it refuse with exit 2.

### Why
- A test that fails a brief-valid design measures the suite, not the agent.

### What worked
- References: poll 28/28, board 26/26, qa 29/29.
- Final prove: see Step 5.

### What didn't work
- The mechanical rewrite to rotating roles (`ann`→`g.a` outside strings and comments) also rewrote two closures outside any subtest (`votesIn`, `inQueue` in `qa_eval_test.go`) to use `g.c`/`g.b`, which are not in scope there. I saw it reading the file before compiling, pointed them at fixed named guests (Ann, Ben), and `go vet -tags sqlite_fts5 ./pkg/host` (with the files copied in) was then clean.

### What I learned
- Rotating roles changes no rule a subtest checks; only the "queue fields" name check needed `g.a.label` instead of "Ann".

### What was tricky to build
- Keeping subtest names literal (the runner greps them) while sharing helpers: helpers take the caller (`answerBy(t, r.admin)`), and the subtests stay one line each.

### What warrants a second pair of eyes
- The literal readings kept as their own subtests (README "Ambiguities"): "vote option not an integer", "results summary null", "suggest by store owner refused", "upvote again succeeds", "move to an unknown column". The coordinator may drop any of them.

### What should be done in the future
- Freeze the files by hash at first use (playbook §5).

### Code review instructions
- `eval_common_test.go` (`trio`, `hevAppFiles`, owner page in `hevSetup`, `directWrites`), `qa_eval_test.go` (upvote split).

### Technical details
- Subtests: poll 28, board 26, qa 29 (10 shared in each).

## Step 5: Final prove run

The last `prove.sh` run with the final files: the references pass every
subtest and all 60 wrong variants are caught. `prove-output.md` is that
run's report. The throwaway worktrees (`hidden-prove`, made and removed by
`prove.sh`, and my `hidden-dev`) are removed; the base worktree is
unchanged; nothing in `10-hidden/` is staged.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the proof the task asks for, on the frozen files.
**Inferred user intent:** see Step 1.
**Commit (code):** none.

### What I did
- `./prove.sh > /dev/null` (report tee'd to `prove-output.md`), started 2026-11-30 21:33:32, exit 0, about 3 minutes.

### Why
- The suite changed after run 3 (rotation, base64 push, upvote split, the owner's page), so the proof had to be redone on the final files.

### What worked
- References: poll 28/28, board 26/26, qa 29/29, `repo changed by the run: False`.
- Variants: 60/60 caught (poll 27, board 14, qa 19). `polls-admin-writable` (`write: "admin"`) fails only "no direct page writes by the store owner"; `no-agent` fails only "agent capability"; `upvote-again-conflict` fails only "upvote again succeeds".
- Every app-specific subtest is failed by at least one variant. The shared subtests (agent, type, the six setName rules, both no-direct-write subtests) are the same code in all three apps and are proven through the poll variants (`no-agent`, `wrong-type`, `setname-result`, `names-untrimmed`, `name-33`, `names-case-sensitive`, `llm-allowed`, `polls-page-writable`, `polls-admin-writable`); in the board and qa tables of `prove-output.md` their rows show "-" for that reason (except the collection-specific "no direct page writes").

### What didn't work
- No failures in the final run.

### What I learned
- N/A beyond Steps 3–4.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The ambiguity list in `README.md`, especially the literal readings kept as separate subtests.

### What should be done in the future
- Run `run-hidden.sh` on each agent's clone after its implementation turn; hash-freeze the four `*_test.go` files at first use; give each agent its `results.md` (failing subtests with their inputs) in the report turn.

### Code review instructions
- `./prove.sh` (needs the base worktree and no `…/scratchpad/hidden-prove`); `./run-hidden.sh -o <dir> <clone>`.

### Technical details
- Subtest counts: poll 28, board 26, qa 29; variants: poll 27, board 14, qa 19.
