---
Title: "Diary: authorization evidence"
Ticket: SLOP3-028
Status: active
Topics:
    - auth
    - authz
    - access
    - security
    - architecture
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-28T03:10:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: authorization evidence

This is the diary of the subagent that mapped slop's authorization for SLOP3-028. Its output is `reference/04-evidence-authorization.md` in this ticket. The code read is the SLOP3-027 worktree `g27` (`task/slop3-027-grove-workbench` at `5f1253a`, which is origin/main `c5c6658` plus 9 commits). No file under `pkg/`, `cmd/`, `apps/` or `web/` was changed. Every experiment ran from the session scratchpad, and `git status --short` in the worktree stayed empty throughout.

## Step 1: Read the core: the verb table, the action floors, the level function

I read the three packages that make up the decision path: `pkg/verbs` (the table and its gate), `pkg/authz` (actions and floors) and `pkg/access` (principals, audiences, levels). The aim was to describe `Table.Call` from start to finish and to find every place that reads `Scope`, `Effect` and `HasScope`. By the end I had the order of the checks and a first list of things that do not line up. One example: `Effect` and `Scope` mean different things, and there are four separate ways to say "admin only".

The core is small: `verb.go` has 345 lines, `def.go` 433, `actions.go` 97, `check.go` 295 and `principal.go` 116. The decision itself is spread over a lot more code. The store floor is checked by `pkg/commands` through `kernelEnv.open`, not by `pkg/verbs`, and most verb bodies open the store a second time.

### Prompt Context
**Coordinator's brief (verbatim, first lines):** "You are mapping one part of the slop-computer codebase for a design guide. Read-only on code: do NOT modify any file under pkg/, cmd/, apps/ or web/. You only write two files in the ticket (below)." … "We are writing an intern-oriented guide that proposes refactoring identity into one `Principal` with grants (sources of level) and delegates (ceilings: stores, max level, effects, expiry, budget), with one function computing a caller's level and one deciding whether a verb may run. Your area is **authorization**: how slop decides what a principal may do."
**Assistant interpretation:** Produce an evidence reference that gives a file:line for every claim. It covers six questions: verbs, authz, access, policy and LLM, actor requires and db rules, and one worked trace. It describes current behavior only and ends with a list of oddities. The second output is this diary.
**Inferred user intent:** The design guide's author needs a reliable map of where authorization decisions are made today, so the proposed single `level()` and `may()` functions can be checked against everything they would replace.
**Commit (code):** none. This is a read-only investigation at `5f1253a`.

### What I did
- `git log --oneline -3`, `ls pkg`, and `wc -l` on `pkg/verbs`, `pkg/authz` and `pkg/access`.
- Read all of `pkg/verbs/verb.go`, `def.go`, `confirm.go`, `pkg/authz/actions.go`, `code.go`, `pkg/access/check.go` and `principal.go` (`cat -n`).
- Read `pkg/rt/rules.go`, `pkg/sysdb/records.go:1-134` (roles, scopes, `GroupsOf`), `pkg/commands/commands.go` (`Install`, `Env.Check`), `pkg/commands/env.go` (`kernelEnv.open`, `who`) and `pkg/kernel/open.go`.
- Grepped for the read sites: `grep -rnE "\.Scope\b"`, `"\.Effect\b"` and `HasScope` across `pkg cmd apps`, excluding tests.
- Grepped `Effect:` and `AdminOnly: true` to list the non-default verbs.

### Why
- The brief asks for `Table.Call` "from start to finish", and the store half of the floor lives outside `pkg/verbs`. So I followed `Stores` to its only implementation, `commands.Env` (`commands.go:69`, `:76-79`).

### What worked
- `Table.Call` is linear. The order is `Check` (exists → `callable` → required args), then the store floor, then `Run` (`verb.go:269-345`).
- `Checker.Level` is the single max-of-sources and min-of-ceilings function its comment promises (`check.go:151-223`). It has exactly one ceiling, `kindCap`.

### What didn't work
- My first `grep -rn ... --include=*.go` failed in zsh with `(eval):1: no matches found: --include=*.go`, because the unquoted glob was expanded. Quoting the pattern (`--include='*.go'`) fixed it.
- My first attempt to print `pkg/doors/actors/modules.go` with shifted line numbers used a broken `awk` that printed blank bodies. I switched to `awk 'NR>=a && NR<=b {print NR"\t"$0}'`.
- `cat -n` on several files at once numbers the lines continuously. I re-derived the per-file numbers with `grep -n` before citing them (`principal.go` and `actions.go`).

### What I learned
- `doc.write`'s floor is **view**, not interact (`actions.go:54`). Writing is decided per path by the db rules, whose default write level is interact (`rules.go:110`).
- `callable` checks only the admin half of the floor: it passes the level as `LevelOwner` (`verb.go:334`).
- A token's scopes reach `Level` only as "has none" → `none` (`check.go:230-231`). A read token holds its person's full level.

### What was tricky to build
- Two different dumps share the name "default". `verbs.Default` is an unbound table used only for listing in the CLI (`verb.go:102-105`). The real table is built by the host through `commands.Install(t, env)`, which also sets `t.Stores = e` (`commands.go:62-72`).

### What warrants a second pair of eyes
- `callable` dereferences `p.Kind` when `p` is nil (`verb.go:336`, `:341`). No door passes nil today, but the `Principal` methods are nil-safe and this function is not.

### What should be done in the future
- N/A for this step. Findings feed §7 of the report.

### Code review instructions
- Start at `pkg/verbs/verb.go:269` (`Call`), then `:303` (`Check`) and `:326` (`callable`). Then `pkg/commands/env.go:104` and `pkg/access/check.go:160`.

### Technical details
- The order of checks inside `callable`: scope (`:327`), action declared (`:330`), the role floor and `AdminOnly` (`:333-340`), guest write (`:341`).

## Step 2: Follow decisions out into the doors: policy, LLM, actors, db rules

I followed every place where a decision is made outside the verb gate:
- the page runtime's `rpcTable`/`viewMay`/`grantedCaps`;
- the policy matrix and the places each cell is read;
- LLM access and who pays;
- actor `requires`, `ctx.need`, and HTTP route levels;
- the db rules and where they are and are not enforced.

The result was a list of read sites for each policy cell and a payer table. Reading `platformModule` next to `actAs` exposed a likely scope drop, which I then tested in Step 3.

The biggest surprise was that an actor's own `ctx.db` never consults the db rules. Its reads go straight through the turn, and its own queries use `store.Everything` (`pkg/actor/modules.go:334-339`, `:377-381`). The rules bind visitors (pages, verbs), not the app's own code.

### Prompt Context
**Coordinator's brief:** see Step 1.
**Assistant interpretation:** Cover questions 3, 4 and 5 of the brief: audiences and groups, `explain.can`, policy cells and LLM budgets, actor requires, and db rules.
**Inferred user intent:** Every ceiling the proposed delegate model would absorb (policy cells, budgets, scopes, actor requires) must be located.
**Commit (code):** none.

### What I did
- Read:
  - `pkg/doors/pages/views.go:93-198` (`grantedCaps`, `openView`) and `:557-662` (`rpcTable`, `viewMay`, `viewRPC`).
  - `pkg/doors/pages/live.go:609-651` (the epoch recheck).
  - `pkg/doors/pages/sample.go`, `agent.go`, `actors.go` and `apitoken.go`.
  - `pkg/caps/db/db.go:66-300`.
- Read `pkg/policy/policy.go`, `pkg/commands/policy.go:60-240`, `pkg/llm/llmaccess.go`, `pkg/caps/sample/sample.go` and `verb.go`, and `pkg/doors/actors/sample.go`.
- Read in `pkg/actor`:
  - `manager.go`: 109-140 (`allowed`, `need`), 290-433 (`storeVisitor`, `withLLM`, `VisitorOf`) and 480-660 (`setup`, `Call`, `mayCall`, `Requires`).
  - `actor.go`: 30-70 (`Visitor`), 428-470 (`requires` parse) and 925-950 (`ctx.need`).
  - `modules.go`: 265-470 (`dbView`, the db module) and 590-718 (`use('stores')`).
- Read `pkg/doors/actors/modules.go:143-214` (`callVerb`, `actAs`), `platform.go` and `modsystem.go`.
- Read `pkg/commands/access.go` (explain.can and links), `docs.go`, and `stores.go:150-195` (grants).
- Ran these greps (all excluding tests):
  - `grep -rn "Payer" pkg`;
  - `grep -rn "requires\|Requires" pkg/actor …`;
  - `grep -rn 'Need("\|need("\|Allowed("\|AllowedAny("\|Policy\["\|Gov.Policy(' pkg`, for every policy cell read site;
  - `grep -rn "authz\.Floor\|authz\.Of\|…\|\.Access\.Can(\|\.Access\.Level(" pkg cmd`, for every caller of the decision functions.

### Why
- The brief names `withLLM`, `llm.set`, the policy cells and actor `requires` explicitly. The guide needs each mapped to a concrete line.

### What worked
- Policy is a single function, `Governance.Policy` (`policy/policy.go:46-53`), but it is read in about ten places, with two lifetimes: frozen at view open for pages (`views.go:183-186`), and per call for actors (`manager.go:109-118`).
- Payers are clear in the code: a page pays as `v.User`, a person event as the person, and alarms and reactors as `store:<id>` (`manager.go:355-363`). The existing test `TestAlarmSampleNeedsStoreCellAndBudget` asserts the last one.

### What didn't work
- No failures in this step.

### What I learned
- Two comments are stale: `actor.go:48-50` and `caps/sample/sample.go:8-11` still say the owner pays for alarms.
- `grant.set` has Effect `write`, not `govern`, so `use('system').grants.set` does not ask the person to confirm (`modsystem.go:19`). This is despite `def.go:43` listing grants under govern.
- The `agent` page capability has no policy cell of its own and rides on `sample` (`views.go:119-122`).
- `explain.can` computes `Access.Level` and `authz.Floor`, but never `verbs.callable` (`commands/access.go:61-138`).

### What was tricky to build
- A Principal is rebuilt in four places, each differently: `viewPrincipal` (person only, `pages/actors.go:22-31`), `actAs` (keeps scopes, `doors/actors/modules.go:192-214`), `platformModule` (`PersonAs(v.Payer)`, drops scopes, `platform.go:42-47`) and `use('stores')` (always the store, `actor/modules.go:603`). Telling them apart took a side-by-side reading.

### What warrants a second pair of eyes
- The platform module's scope drop (tested in Step 3).
- An actor acting as `store:<id>` that reads other stores through `_stores` or aliases appears to be judged as an anonymous visitor. The chain is: `dbView` sets `User: "store:<id>"` (`actor/modules.go:285`), `viewPrincipal` → `PersonAs` returns nil, and `Access.Level(nil, row)` follows (`caps/db/db.go:157`). This is by reading only; I did not test it.

### What should be done in the future
- A probe for the store-visitor `_stores` read (above), if the guide relies on it.

### Code review instructions
- Compare `pkg/doors/actors/platform.go:36-47` with `pkg/doors/actors/modules.go:192-214`.
- Read `pkg/actor/modules.go:324-399`: there is no rule check for the actor's own store.

### Technical details
- The cell read sites are tabulated in §4.1 of the report, and the payers in §4.2.

## Step 3: Execute evidence: the verb inventory, a `docs.set` trace, the platform-scope probe, existing tests

I didn't want the brief's worked trace (question 6) to rest only on reading. I ran it against a real server built by the host test harness. I also needed the verb inventory with each verb's Scope, Effect, Action and StoreArg, which `slop verbs` does not print.

Neither experiment could add a file to the repo. I used two techniques that leave the worktree untouched. The first was a separate scratch Go module that imports the worktree through a `replace` directive. The second was `go test -overlay`, which injects a test file into `pkg/host` for one run without writing it there. Both worked, and `git status --short` stayed empty.

### Prompt Context
**Coordinator's brief:** see Step 1.
**Assistant interpretation:** Question 6 asks for "every check that runs, in order, with the function and the decision" for a read+write token and a read-only token calling `docs.set` with an `interact` grant.
**Inferred user intent:** A trace observed on a running system, not only a reconstruction from reading.
**Commit (code):** none.

### What I did
- Built the verb dump at `scratchpad/verbdump/` with `go.mod` (`replace github.com/go-go-golems/slop-computer => …/g27`) and the worktree's `go.sum`. Ran:
  `GOFLAGS=-mod=mod GOPROXY=off go run . > verbs.tsv` (exit 0, 93 lines).
- Ran a second version of the dump that counts verbs per action and lists store-action verbs whose store argument is optional. The only one is `app.modules`, with `storeArg=app` and `required=false`.
- Ran the `docs.set` trace probe:
  `go test -overlay $D/overlay/overlay.json ./pkg/host -run TestZZTraceDocsSet -v -count=1` (PASS, 0.05s).
- Ran the platform-scope probe:
  `go test -overlay $D/overlay/overlay2.json ./pkg/host -run TestZZPlatformKeepsScopes -v -count=1` (PASS, 0.09s).
- Ran the existing tests:
  - `go test -count=1 ./pkg/access ./pkg/authz ./pkg/verbs`: all three `ok`.
  - `go test -count=1 ./pkg/host -run 'TestCallChecksTheFloor|TestExplainAction|TestAdminPowerNeedsTheAdminScope|TestReadTokensReadAtTheirLevel|TestActionWithoutRequiresNeedsAdmin|TestAlarmSampleNeedsStoreCellAndBudget|TestAlarmPlatformActsAsStore|TestGroupsByKind|TestPendingOwnerCappedAtInteract'`: `ok`, 1.466s.
- Ran `git status --short` in the worktree after each probe: empty.

### Why
- The overlay keeps the worktree pristine, as the brief requires, and still uses the real host, doors and harness (`pkg/host/harness_test.go:42-177`).

### What worked
- The trace confirmed the gate order:
  - read+write token with an interact grant: 200;
  - read-only token: 403 "this token lacks the write scope", with no trace;
  - no grant: 404 "no store shared";
  - view grant: 403 "writing notes/a needs interact", with a 4-line trace;
  - no store: 400 "docs.set needs store";
  - unknown argument: 400 "takes no argument", raised after the floor.
- `explain.can --path notes/a --op write` with the **read-only** token returned `ok: true`. Explain disagrees with the dispatcher.
- The platform probe confirmed the scope drop. An admin's read+write token (no admin scope) got 404 calling `grant.set` on Mia's store directly. `actor.call` → `platform.grants.set` on the same store returned `{ok: true}`, and `grant.ls` afterwards showed the new `@guest view` grant created by the admin's id.

### What didn't work
- No failures. The first build of the scratch module downloaded nothing (`GOPROXY=off` succeeded from the module cache).

### What I learned
- The trace line `"writing needs view"` in the view-grant denial comes from the **second** store open, inside `applyDocs` (`docs.go:160`). The table's own floor check leaves no trace on success.
- Grants written by `grant.set` show `via: "direct"` in the trace.

### What was tricky to build
- `whoami` returns the person's id at the top level (`"id": "usr_…"`), and I needed it to grant to Mia by id. The probe handles both shapes.
- In the platform probe, the policy cell had to be on for `@member`, not `@admin`, because the token's audience is member: `Role()` downgrades an admin token without the admin scope (`principal.go:86-88`).

### What warrants a second pair of eyes
- The platform finding is a privilege escalation. Any admin token issued with only `read,write` (for example to an agent) regains full admin through any app that has `slop.platform` and the `platform` cell on for its audience. The decision whether this is a bug or accepted is a security call that belongs to the guide's author or the owner.

### What should be done in the future
- Promote the platform probe to a real regression test when someone fixes it. That is outside this read-only task.

### Code review instructions
- To reproduce, recreate the two overlay files from Technical details, write `overlay.json` mapping `…/g27/pkg/host/zz_*_test.go` to them, and run the `go test -overlay` commands above.

### Technical details

The overlay map (`$D` is the session scratchpad):

```json
{"Replace": {"$D/g27/pkg/host/zz_trace_test.go": "$D/overlay/zz_trace_test.go",
             "$D/g27/pkg/host/zz_platform_scope_test.go": "$D/overlay/zz_platform_scope_test.go"}}
```

The trace probe (essential lines):

```go
owner := h.tokenFor("olga@example.com", "read", "write")
h.call(owner, "store.new", map[string]any{"id": "shared"})
rw := h.tokenFor("mia@example.com", "read", "write")
ro := h.tokenFor("mia@example.com", "read")
// …no grant → api(rw, docs.set); grant view → api(rw, docs.set);
// grant interact → api(rw, docs.set), api(ro, docs.set), api(ro, docs.get),
// api(rw, explain.can {action: doc.write}), api(ro, explain.can {path, op: write}),
// api(rw, docs.set without store), api(rw, docs.set with bogus arg)
```

Observed outputs (ids shortened):

```text
rw docs.set, no grant (404):        {"code":"not_found","message":"no store shared"}
rw docs.set, view grant (403):      {"code":"permission_denied","message":"writing notes/a needs interact",
                                     "trace":["audience member (usr_…)","grant usr_… view on shared (direct)",
                                              "writing needs view","rule notes/a: write needs interact"]}
rw docs.set, interact grant (200):  {"result":{"count":1,"rev":2,"versions":{"notes/a":1}}}
ro docs.set, interact grant (403):  {"code":"permission_denied","message":"this token lacks the write scope"}
ro docs.get, interact grant (200):  {"result":{… "path":"notes/a","version":1}}
rw explain.can doc.write (200):     ok true, level interact, trace [audience…, grant… interact…, "doc.write: the floor holds"]
ro explain.can path write (200):    ok true, level interact, need interact
rw docs.set, no store (400):        {"code":"invalid_argument","message":"docs.set needs store"}
rw docs.set, unknown arg (400):     {"code":"invalid_argument","message":"docs.set takes no argument \"bogus\""}
```

The platform probe's actor and its result:

```js
const platform = use('platform');
defineActor({ actions: { share: { requires: 'view', run(ctx, args) {
  try { platform.grants.set({ store: 'mias', subject: '@guest', level: 'view' }); return { ok: true }; }
  catch (e) { return { code: e.code || String(e), message: e.message }; } } } } });
```

```text
app.json: {"title":"PF","actor":"actor.js","capabilities":{"db":{}},"slop":{"platform":["grants.set"]}}
policy.set pf platform @member on   (by the full admin token)
write token, grant.set directly (404):                     {"code":"not_found","message":"no store mias"}
write token, actor.call share -> platform.grants.set (200): {"result":{"ok":true}}
grants on mias afterwards (200): [{"subject":"@guest","level":"view","createdBy":"usr_<admin>","via":"direct"}]
```

The verb dump program (core):

```go
t := verbs.NewTable(); commands.Install(t, nil)
for _, v := range t.All() { spec, _ := authz.Of(v.Action); /* print Name, Scope, Effect, Action, AdminOnly, StoreArg */ }
```

Counts per action: account 14, actor.call 1, doc.read 3, doc.write 4, platform 3, platform.admin 23, program 2, store.admin 24, store.create 1, store.owner 3, store.read 15. Total 93.

## Step 4: Branch provenance and writing the report

I checked which cited lines exist only on the SLOP3-027 branch, so the guide does not present branch-only behavior as main. Then I wrote the report. The branch touches authorization in two commits: `0f7a5ea` (eval reads Effect for read-only mode, declares `Effect: write`, adds `eval.access`) and `9e707bf` (`TokenName`, `Visitor.Cred`/`CameWith`). Everything else cited is identical on main.

### Prompt Context
**Coordinator's brief:** see Step 1. It also asked: "note when something you cite only exists on this branch, e.g. `git log c5c6658..HEAD -- <file>`".
**Assistant interpretation:** Mark the branch-only lines with **[branch]**, and note that line numbers shift in `principal.go`.
**Inferred user intent:** Citations that stay valid when the guide is read against main.
**Commit (code):** none.

### What I did
- `git log --oneline c5c6658..HEAD` (9 commits).
- `git diff --stat c5c6658..HEAD -- pkg/verbs pkg/authz pkg/access pkg/commands pkg/policy pkg/llm pkg/actor pkg/doors pkg/caps pkg/rt pkg/kernel pkg/registry pkg/sysdb pkg/identity`.
- `git diff c5c6658..HEAD -- <the 9 touched files>`.
- `for f in …; do git log --format=%h c5c6658..HEAD -- $f; done`.
- Wrote `reference/04-evidence-authorization.md` (§0-§7) and this diary.

### Why
- `principal.go` gained 3 lines (`TokenName`) at line 25. Every later line in that file differs by 3 on main.

### What worked
- `pkg/verbs`, `pkg/authz`, `pkg/access/check.go`, `pkg/policy`, `pkg/llm`, `pkg/caps`, `pkg/rt` and `pkg/doors/pages/views.go` are unchanged on the branch, so most citations hold on main as they are.

### What didn't work
- No failures.

### What I learned
- On main, `eval --readOnly` still refused by **Scope** (`v.Scope != verbs.Read`). The branch switched it to Effect because `app.verb` has Scope read but may write (`eval.go:86-88` **[branch]**).

### What was tricky to build
- Keeping the report dense without reproducing code: I used tables for the verb inventory, the read sites and the payers, and cited lines in place of snippets except for the two observed JSON outputs.

### What warrants a second pair of eyes
- Report §7 items 1 (platform scope drop, tested), 4 (unreachable `link.*` admin bypass, read only), 7 (explain.can vs the dispatcher, tested) and 8 (store visitor judged as anonymous on remote reads, read only).

### What should be done in the future
- If the guide's single `may()` function is meant to replace `verbs.callable` + `Stores.Check` + the Run-level opens, the double store open (report §7 item 3) and the per-door rebuilding of principals (§7 item 8) are the places to check first.

### Code review instructions
- Read the report top to bottom, and spot-check citations with `awk 'NR>=a && NR<=b {print NR"\t"$0}' <file>` in the worktree at `5f1253a`.

### Technical details
- Outputs: `ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/reference/04-evidence-authorization.md`, and this file.
- The scratch artifacts (not durable): `scratchpad/verbdump/{main.go,go.mod,verbs.tsv}` and `scratchpad/overlay/{zz_trace_test.go,zz_platform_scope_test.go,overlay.json,overlay2.json,trace.out,platform.out}` under `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/`.
